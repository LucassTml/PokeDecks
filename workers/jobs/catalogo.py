"""Catálogo, fichas e câmbio."""
from __future__ import annotations

import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from pydantic import ValidationError

import httpx

from ..adapters import pokemontcg
from ..adapters.ptax import Ptax
from ..adapters.tcgdex import TCGdex, ordem_numero, peso_raridade, principal
from ..banco import Cambio, Execucao, gravar_precos
from ..config import carregar
from ..modelos import Colecao, FichaCarta
from ..rede import FonteIndisponivel

# Sufixos que não fazem parte do nome da espécie. Em japonês eles vêm colados ao nome.
SUFIXO = re.compile(r"(?:[ -]|(?<=[぀-ヿ]))(?:VMAX|VSTAR|V-UNION|GX|EX|ex|BREAK|LV\.X|Star|☆|δ|V)$")


def cambio(conexao, run: Execucao, *, inicio: date | None = None) -> None:
    ultimo = conexao.execute("select max(day) as dia from fx_rates").fetchone()["dia"]
    padrao = carregar("coleta")["historico"]["inicio"] - timedelta(days=10)
    comeco = inicio or (ultimo - timedelta(days=5) if ultimo else padrao)
    taxas = Ptax().buscar_taxas(comeco, date.today())
    with conexao.cursor() as cur:
        cur.executemany("""insert into fx_rates (day, currency, rate) values (%s, %s, %s)
                           on conflict (day, currency) do update set rate = excluded.rate""",
                        [(t.dia, t.moeda, t.valor) for t in taxas])
    run.contagens["taxas"] = len(taxas)


def semear_raridades(conexao) -> None:
    """Semeia os pesos iniciais; o que o admin editar não é sobrescrito."""
    for linha in conexao.execute("select distinct rarity from cards where rarity is not null").fetchall():
        conexao.execute("insert into rarity_ranks (rarity, weight) values (%s, %s) on conflict do nothing",
                        (linha["rarity"], peso_raridade(linha["rarity"])))
    conexao.execute("""
        update cards set rarity_rank = p.peso from (
          select c.id, (select weight from rarity_ranks r where r.rarity = c.rarity and r.era in (s.series_id, '*')
                        order by r.era = '*' limit 1) as peso
          from cards c join sets s on s.id = c.set_id where c.rarity is not null) p
        where p.id = cards.id and p.peso is not null and cards.rarity_rank is distinct from p.peso""")


def gravar_colecao(conexao, colecao: Colecao, nome_en: str | None, nomes_en: dict[str, str]) -> int:
    with conexao.transaction(), conexao.cursor() as cur:
        cur.execute("""
            insert into sets (id, tcg_id, language, name, name_en, series, series_id, release_date, total, official, logo, symbol)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            on conflict (id) do update set name = excluded.name, name_en = excluded.name_en, series = excluded.series,
              series_id = excluded.series_id, release_date = excluded.release_date, total = excluded.total,
              official = excluded.official, logo = excluded.logo, symbol = excluded.symbol, updated_at = now()""",
            (colecao.id, colecao.tcg_id, colecao.idioma, colecao.nome, nome_en, colecao.serie, colecao.serie_id,
             colecao.lancamento, colecao.total, colecao.oficial, colecao.logo, colecao.simbolo))
        cur.executemany("""
            insert into cards (id, tcg_id, set_id, language, name, name_en, number, number_sort, image, english_id)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            on conflict (id) do update set name = excluded.name, number = excluded.number, number_sort = excluded.number_sort,
              name_en = coalesce(excluded.name_en, cards.name_en), english_id = excluded.english_id,
              image = coalesce(excluded.image, cards.image), updated_at = now()
            where cards.origin = 'tcgdex'""",
            [(f"{colecao.idioma}:{c['id']}", c["id"], colecao.id, colecao.idioma, c["name"], nomes_en.get(c["id"]),
              c["localId"], ordem_numero(c["localId"]), c.get("image"), c["id"] if c["id"] in nomes_en else None)
             for c in colecao.cartas])
    return len(colecao.cartas)


def catalogo(conexao, run: Execucao, *, colecoes: list[str] | None = None) -> None:
    """Importa coleções e a lista de cartas. Sem argumento, traz tudo de PT e JA."""
    fonte = TCGdex()
    em_ingles = {item["id"] for item in fonte.listar_colecoes("en")}
    if colecoes:
        alvos = [tuple(c.split(":", 1)) for c in colecoes]
    else:
        alvos = [(idioma, item["id"]) for idioma in ("pt", "ja") for item in fonte.listar_colecoes(idioma)]
    for idioma, codigo in alvos:
        try:
            colecao = fonte.buscar_colecao(idioma, codigo)
            if colecao is None:
                run.somar("digitais_ignoradas")
                continue
            # O ID igual só significa a mesma carta entre edições internacionais; no Japão a numeração é própria.
            nome_en, nomes = fonte.nomes_em_ingles(codigo) if idioma == "pt" and codigo in em_ingles else (None, {})
            run.somar("cartas", gravar_colecao(conexao, colecao, nome_en, nomes))
            run.somar("colecoes")
        except FonteIndisponivel as erro:
            run.somar("colecoes_com_erro")
            run.parcial(str(erro))
    especies(conexao)


TCGPLAYER_IMAGEM = "https://tcgplayer-cdn.tcgplayer.com/product/"


def imagens(conexao, run: Execucao) -> None:
    """Carta sem foto no TCGdex ganha uma de reserva: a mesma carta em inglês no TCGdex ou o produto no TCGplayer.
    A própria foto, quando o TCGdex publicar, passa na frente sozinha."""
    fonte = TCGdex()
    em_ingles = {item["id"] for item in fonte.listar_colecoes("en")}
    colecoes = conexao.execute("""select distinct s.tcg_id from cards c join sets s on s.id = c.set_id
                                  where c.language = 'pt' and c.image is null and c.image_alt is null""").fetchall()
    for s in colecoes:
        if s["tcg_id"] not in em_ingles:
            continue
        try:
            achadas = fonte.imagens_em_ingles(s["tcg_id"])
        except FonteIndisponivel as erro:
            run.parcial(str(erro))
            continue
        run.somar("ingles", conexao.execute("""
            update cards c set image_alt = x.url, image_alt_source = 'tcgdex_en'
            from unnest(%s::text[], %s::text[]) as x(id, url) where c.id = x.id and c.image is null""",
            ([f"pt:{i}" for i in achadas], list(achadas.values()))).rowcount)
    # O produto do TCGplayer é a impressão em inglês para cartas PT e a japonesa para cartas JA.
    run.somar("tcgplayer", conexao.execute("""
        update cards c set image_alt = %s || v.tcgplayer_id, image_alt_source = 'tcgplayer'
        from (select distinct on (card_id) card_id, tcgplayer_id from card_variants where tcgplayer_id is not null
              order by card_id, is_primary desc, id) v
        where v.card_id = c.id and c.image is null and c.image_alt is null""", (TCGPLAYER_IMAGEM,)).rowcount)
    conferir_imagens(conexao, run)
    reservas_pokemontcg(conexao, run)
    # O produto do TCGplayer também cobre as imagens quebradas que o pokemontcg.io não tem.
    run.somar("tcgplayer_quebradas", conexao.execute("""
        update cards c set image_alt = %s || v.tcgplayer_id, image_alt_source = 'tcgplayer'
        from (select distinct on (card_id) card_id, tcgplayer_id from card_variants where tcgplayer_id is not null
              order by card_id, is_primary desc, id) v
        where v.card_id = c.id and c.image_broken and c.image_alt is null""", (TCGPLAYER_IMAGEM,)).rowcount)
    run.somar("sem_imagem", conexao.execute(
        "select count(*) as n from cards where (image is null or image_broken) and image_alt is null").fetchone()["n"])


def conferir_imagens(conexao, run: Execucao) -> None:
    """O TCGdex às vezes declara a imagem e não publica o arquivo. Confere as cartas em português dos últimos 5 anos
    (uma vez; as quebradas de novo a cada semana) e marca as que respondem 404."""
    cartas = conexao.execute("""
        select c.id, c.image from cards c join sets s on s.id = c.set_id
        where c.language = 'pt' and c.image is not null and s.release_date > current_date - interval '5 years'
          and (c.image_checked_at is null or (c.image_broken and c.image_checked_at < now() - interval '7 days'))""").fetchall()
    if not cartas:
        return
    with httpx.Client(timeout=20, follow_redirects=True) as http:
        def quebrada(carta: dict) -> tuple[str, bool | None]:
            try:
                return carta["id"], http.head(f"{carta['image']}/low.webp").status_code == 404
            except httpx.HTTPError:
                return carta["id"], None         # sem resposta: confere de novo na próxima vez
        with ThreadPoolExecutor(8) as grupo:
            resultado = [r for r in grupo.map(quebrada, cartas) if r[1] is not None]
    conexao.execute("""update cards c set image_broken = x.quebrada, image_checked_at = now()
                       from unnest(%s::text[], %s::bool[]) as x(id, quebrada) where c.id = x.id""",
                    ([r[0] for r in resultado], [r[1] for r in resultado]))
    run.somar("conferidas", len(resultado))
    run.somar("quebradas", sum(1 for r in resultado if r[1]))


def reservas_pokemontcg(conexao, run: Execucao) -> None:
    """Cartas em português sem foto (ou com a do TCGdex quebrada) recebem a da carta em inglês no pokemontcg.io,
    pela coleção de mesmo nome e o número. Coleções sem logo no TCGdex recebem o logo de lá."""
    fonte = pokemontcg.PokemonTcg()
    try:
        colecoes = fonte.colecoes()
    except FonteIndisponivel as erro:
        run.parcial(str(erro))
        return
    sets = conexao.execute("select id, name_en, release_date, logo from sets where language = 'pt'").fetchall()
    logos = []
    for s in sets:
        achada = pokemontcg.corresponder(colecoes, s["name_en"], s["release_date"])
        if achada and achada["images"].get("logo") and not logo_ok(s["logo"]):
            logos.append((s["id"], achada["images"]["logo"]))
    conexao.execute("update sets s set logo_alt = x.logo from unnest(%s::text[], %s::text[]) as x(id, logo) where s.id = x.id",
                    ([l[0] for l in logos], [l[1] for l in logos]))
    run.somar("logos", len(logos))
    faltam = conexao.execute("""
        select s.id as set_id, s.name_en, s.release_date, array_agg(c.id) as ids, array_agg(c.number) as numeros
        from cards c join sets s on s.id = c.set_id
        where c.language = 'pt' and (c.image is null or c.image_broken)
          and (c.image_alt is null or c.image_alt_source = 'tcgplayer')
        group by s.id""").fetchall()
    for grupo in faltam:
        achada = pokemontcg.corresponder(colecoes, grupo["name_en"], grupo["release_date"])
        if not achada:
            continue
        try:
            imagens = fonte.imagens(achada["id"])
        except FonteIndisponivel as erro:
            run.parcial(str(erro))
            continue
        pares = [(i, imagens[pokemontcg.numero(n)]) for i, n in zip(grupo["ids"], grupo["numeros"]) if pokemontcg.numero(n) in imagens]
        run.somar("pokemontcg", conexao.execute("""
            update cards c set image_alt = x.url, image_alt_source = 'pokemontcg'
            from unnest(%s::text[], %s::text[]) as x(id, url) where c.id = x.id""",
            ([p[0] for p in pares], [p[1] for p in pares])).rowcount)


_logos: dict[str, bool] = {}


def logo_ok(url: str | None) -> bool:
    """Logo do TCGdex que existe de verdade (alguns respondem 404)."""
    if not url:
        return False
    if url not in _logos:
        try:
            _logos[url] = httpx.head(url, timeout=15, follow_redirects=True).status_code == 200
        except httpx.HTTPError:
            _logos[url] = True               # sem resposta agora: não troca
    return _logos[url]


def gravar_ficha(conexao, ficha: FichaCarta) -> None:
    with conexao.transaction(), conexao.cursor() as cur:
        cur.execute("""
            update cards set name = %s, rarity = %s, rarity_rank = coalesce((
                select weight from rarity_ranks r where r.rarity = %s and r.era = '*'), %s), category = %s, illustrator = %s,
              image = coalesce(%s, image), types = %s, dex = %s, detailed_at = now(), updated_at = now()
            where id = %s""",
            (ficha.nome, ficha.raridade, ficha.raridade, peso_raridade(ficha.raridade), ficha.categoria, ficha.ilustrador,
             ficha.imagem, ficha.tipos, ficha.dex, ficha.id))
        escolhida = principal(v.acabamento for v in ficha.variantes)
        cur.execute("update card_variants set is_primary = false where card_id = %s and is_primary and finish <> %s",
                    (ficha.id, escolhida))
        cur.executemany("""
            insert into card_variants (id, card_id, finish, is_primary, tcgplayer_id, cardmarket_id) values (%s, %s, %s, %s, %s, %s)
            on conflict (id) do update set is_primary = excluded.is_primary,
              tcgplayer_id = coalesce(excluded.tcgplayer_id, card_variants.tcgplayer_id),
              cardmarket_id = coalesce(excluded.cardmarket_id, card_variants.cardmarket_id)""",
            [(f"{ficha.id}|{v.acabamento}", ficha.id, v.acabamento, v.acabamento == escolhida, v.tcgplayer_id, v.cardmarket_id)
             for v in ficha.variantes])


def fichas(conexao, run: Execucao, *, limite: int | None = None, colecoes: list[str] | None = None, horas: int | None = None) -> None:
    """Lê a ficha completa em rodízio: primeiro o que está em carteiras, desejos ou foi mais visto."""
    cfg = carregar("coleta")
    quantidade = limite or cfg["rodizio"]["fichas_por_execucao"]
    recorte = [f"{idioma}:{codigo}" for idioma, codigos in cfg["recorte"].items() for codigo in codigos]
    fila = conexao.execute("""
        select c.id from cards c join sets s on s.id = c.set_id
        where c.origin = 'tcgdex' and (c.detailed_at is null or c.detailed_at < now() - make_interval(hours => %(horas)s))
          and (%(colecoes)s::text[] is null or c.set_id = any (%(colecoes)s))
        order by (
            exists (select 1 from transactions t join card_variants v on v.id = t.variant_id where v.card_id = c.id)
            or exists (select 1 from watchlist w join card_variants v on v.id = w.variant_id where v.card_id = c.id)) desc,
          (c.set_id = any (%(recorte)s)) desc,
          coalesce((select sum(views) from card_views x where x.card_id = c.id and x.day > current_date - 7), 0) desc,
          c.detailed_at nulls first, s.release_date desc nulls last, c.number_sort
        limit %(limite)s""",
        {"horas": cfg["rodizio"]["fichas_horas"] if horas is None else horas, "colecoes": colecoes, "recorte": recorte, "limite": quantidade}).fetchall()
    fonte, taxas = TCGdex(), Cambio(conexao)

    def ler(linha) -> FichaCarta | None:
        try:
            return fonte.buscar_ficha(linha["id"])
        except (FonteIndisponivel, ValidationError, KeyError):
            return None             # uma ficha ruim não derruba o lote; fica para a próxima execução

    with ThreadPoolExecutor(int(os.getenv("TCGDEX_CONCURRENCY") or "4")) as grupo:
        pendentes: list = []
        try:
            for ficha in grupo.map(ler, fila):
                if ficha is None:
                    run.somar("sem_resposta")
                    continue
                gravar_ficha(conexao, ficha)
                run.somar("fichas")
                pendentes.extend(ficha.precos)
                if len(pendentes) >= 1000:
                    run.somar("precos", gravar_precos(conexao, pendentes, taxas))
                    pendentes.clear()
        finally:
            run.somar("precos", gravar_precos(conexao, pendentes, taxas))
    if run.contagens.get("sem_resposta"):
        run.parcial(f"{run.contagens['sem_resposta']} fichas sem resposta válida da fonte.")
    semear_raridades(conexao)
    especies(conexao)


def nome_da_especie(nomes: list[str]) -> str:
    """O menor nome entre as cartas de um Pokémon é o nome da espécie: enfeites só acrescentam texto."""
    return SUFIXO.sub("", min(nomes, key=lambda n: (len(n), n)))


def especies(conexao, run: Execucao | None = None) -> None:
    grupos: dict[int, dict[str, list[str]]] = {}
    for linha in conexao.execute("""select dex[1] as dex, language, coalesce(case when language = 'pt' then name_en end, name) as nome
                                    from cards where cardinality(dex) = 1 and category in ('Pokémon', 'Pokemon')""").fetchall():
        grupos.setdefault(linha["dex"], {}).setdefault(linha["language"], []).append(linha["nome"])
    linhas = [(dex, nome_da_especie(g["pt"]), nome_da_especie(g["ja"]) if "ja" in g else None)
              for dex, g in grupos.items() if "pt" in g]
    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("""insert into pokemon (dex, name, name_ja) values (%s, %s, %s)
                           on conflict (dex) do update set name = excluded.name, name_ja = excluded.name_ja""", linhas)
        # Cartas japonesas ficam buscáveis pelo nome internacional da espécie.
        cur.execute("""
            update cards c set name_en = n.nome from (
              select k.id, string_agg(p.name, ' & ' order by x.ordem) as nome
              from cards k, unnest(k.dex) with ordinality x(dex, ordem) join pokemon p on p.dex = x.dex
              where k.language = 'ja' group by k.id) n
            where n.id = c.id and c.name_en is distinct from n.nome""")
