"""Preços internacionais (tcgcsv), histórico, lacrados e lojas japonesas."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta

from ..adapters.tcgcsv import TcgCsv, agrupar_por_produto, horario_da_fonte, leitura, preco_do_acabamento
from ..adapters.yuyutei import YuyuTei, leitura as leitura_jp, ligar
from ..banco import Cambio, Execucao, gravar_precos, reais
from ..config import carregar
from ..rede import Cliente, FonteBloqueada, FonteIndisponivel, NaoEncontrado


def _variantes(conexao) -> dict[int, list[dict]]:
    produtos = defaultdict(list)
    for r in conexao.execute("""
            select v.id, v.finish, v.tcgplayer_id, c.set_id, c.language, c.rarity_rank, s.release_date, m.price_brl
            from card_variants v join cards c on c.id = v.card_id join sets s on s.id = c.set_id
            left join variant_market m on m.variant_id = v.id where v.tcgplayer_id is not null""").fetchall():
        produtos[r["tcgplayer_id"]].append(r)
    return produtos


def internacional(conexao, run: Execucao, *, forcar: bool = False) -> None:
    """Uma passada por dia em todos os grupos do TCGplayer."""
    fonte, cambio, produtos = TcgCsv(), Cambio(conexao), _variantes(conexao)
    quando = fonte.atualizado_em()
    ja = conexao.execute("""select 1 from price_snapshots where source = 'tcgplayer' and origin = 'historico_fonte'
                            and captured_at = %s limit 1""", (quando,)).fetchone()
    if ja and not forcar:
        run.contagens["sem_novidade"] = 1
        return
    for idioma in ("pt", "ja"):
        for grupo in fonte.grupos(idioma):
            try:
                linhas = fonte.precos_do_grupo(idioma, grupo["groupId"])
            except FonteIndisponivel as erro:
                run.somar("grupos_com_erro")
                run.parcial(str(erro))
                continue
            por_produto = agrupar_por_produto(linhas, set(produtos))
            # A coleção do grupo é a que tem mais cartas em comum; serve para achar os lacrados.
            votos = Counter(v["set_id"] for p in por_produto for v in produtos[p] if v["language"] == idioma)
            if votos:
                colecao, total = votos.most_common(1)[0]
                if total >= 5:
                    conexao.execute("update sets set tcgplayer_group = %s where id = %s", (grupo["groupId"], colecao))
            precos = []
            for produto, opcoes in por_produto.items():
                for v in produtos[produto]:
                    linha = preco_do_acabamento(opcoes, v["finish"])
                    item = linha and leitura(v["id"], linha, quando, historico=True)
                    if item:
                        precos.append(item)
            run.somar("precos", gravar_precos(conexao, precos, cambio))
            run.somar("grupos")


def datas_do_historico(hoje: date) -> list[date]:
    cfg = carregar("coleta")["historico"]
    recentes = [hoje - timedelta(days=n) for n in range(1, cfg["recentes_diarios"] + 1)]
    antigas, dia = [], cfg["inicio"]
    while dia < recentes[-1]:
        antigas.append(dia)
        dia += timedelta(days=cfg["passo_dias"])
    return sorted(recentes + antigas, reverse=True)


def _interessa(v: dict, dia: date, hoje: date, piso: float) -> bool:
    """Guarda todo o passado das cartas de valor e os primeiros meses das raras.

    Os primeiros meses valem mesmo para quem ficou barato depois: sem isso a curva de lançamento
    só enxergaria as cartas que se valorizaram.
    """
    if v["price_brl"] and float(v["price_brl"]) >= piso:
        return True
    lancamento = v["release_date"]
    if lancamento and v["rarity_rank"] >= 50 and 0 <= (dia - lancamento).days <= 135:
        return True
    return (hoje - dia).days <= 35 and dia.weekday() == 0


def historico(conexao, run: Execucao, *, limite: int | None = None) -> None:
    """Importa os arquivos diários ainda não lidos: um por semana desde o início e todos os dos últimos 30 dias."""
    cfg, hoje = carregar("coleta")["historico"], date.today()
    fonte = TcgCsv(Cliente("tcgcsv_arquivo", arquivar=False))
    cambio, produtos = Cambio(conexao), _variantes(conexao)
    lidos = {r["day"] for r in conexao.execute("select day from history_files")}
    for dia in [d for d in datas_do_historico(hoje) if d not in lidos][:limite]:
        try:
            por_produto = agrupar_por_produto(fonte.historico(dia), set(produtos))
        except NaoEncontrado:
            run.somar("dias_sem_arquivo")
            continue
        except (FonteIndisponivel, FonteBloqueada) as erro:
            # Limite da fonte ou queda: para aqui e continua de onde parou na próxima execução.
            run.parcial(f"Parou em {dia:%d/%m/%Y}: {erro}")
            return
        precos = []
        for produto, opcoes in por_produto.items():
            for v in produtos[produto]:
                if not _interessa(v, dia, hoje, cfg["preco_minimo_brl"]):
                    continue
                linha = preco_do_acabamento(opcoes, v["finish"])
                item = linha and leitura(v["id"], linha, horario_da_fonte(dia), historico=True)
                if item:
                    precos.append(item)
        gravados = gravar_precos(conexao, precos, cambio)
        conexao.execute("insert into history_files (day, rows) values (%s, %s) on conflict do nothing", (dia, gravados))
        run.somar("precos", gravados)
        run.somar("dias")
        print(f"{dia}: {gravados} preços", flush=True)


def lacrados(conexao, run: Execucao) -> None:
    fonte, cambio = TcgCsv(), Cambio(conexao)
    quando = fonte.atualizado_em()
    taxa = cambio.em("USD", quando.date())
    for s in conexao.execute("""select id, language, tcgplayer_group from sets where tcgplayer_group is not null
                                order by release_date desc nulls last""").fetchall():
        try:
            itens = fonte.lacrados_do_grupo(s["language"], s["tcgplayer_group"])
            precos = {p["productId"]: p for p in fonte.precos_do_grupo(s["language"], s["tcgplayer_group"])} if itens else {}
        except FonteIndisponivel as erro:
            run.parcial(str(erro))
            continue
        for item in itens:
            chave, mercado = f"tcgplayer:{item.produto}", (precos.get(item.produto) or {}).get("marketPrice")
            conexao.execute("""insert into sealed_products (id, set_id, name, kind, packs, tcgplayer_id, url) values (%s, %s, %s, %s, %s, %s, %s)
                on conflict (id) do update set name = excluded.name, kind = excluded.kind, packs = excluded.packs""",
                (chave, s["id"], item.nome, item.tipo, item.pacotes, item.produto, item.url))
            run.somar("produtos")
            if mercado and taxa:
                conexao.execute("""insert into sealed_prices (product_id, source, captured_at, currency, price, brl)
                    values (%s, 'tcgplayer', %s, 'USD', %s, %s) on conflict do nothing""",
                    (chave, quando, mercado, reais(type(taxa[1])(str(mercado)), taxa[1])))
                run.somar("precos")


def japao(conexao, run: Execucao, *, colecoes: list[str] | None = None, limite: int | None = None) -> None:
    """Preço pedido no Yuyu-tei. Coleções em rodízio, das mais novas e vistas para as mais antigas."""
    quantidade = limite or carregar("coleta")["rodizio"]["japao_por_execucao"]
    fila = conexao.execute("""
        select s.id, s.tcg_id from sets s where s.language = 'ja' and (%(c)s::text[] is null or s.id = any (%(c)s))
          and (s.yuyutei_status is null or s.yuyutei_status <> 'ausente' or s.yuyutei_checked < now() - interval '30 days')
        order by (s.yuyutei_checked is null or s.yuyutei_checked < now() - interval '20 hours') desc, s.yuyutei_checked nulls first,
          s.release_date desc nulls last limit %(n)s""", {"c": colecoes, "n": quantidade}).fetchall()
    fonte, cambio = YuyuTei(), Cambio(conexao)
    for s in fila:
        try:
            anuncios, quando = fonte.buscar_colecao(s["tcg_id"])
        except FonteIndisponivel:
            anuncios = []
        conexao.execute("update sets set yuyutei_checked = now(), yuyutei_status = %s where id = %s",
                        ("lida" if anuncios else "ausente", s["id"]))
        if not anuncios:
            run.somar("colecoes_ausentes")
            continue
        cartas = conexao.execute("""select v.id as variant_id, c.number, c.name from card_variants v join cards c on c.id = v.card_id
                                    where c.set_id = %s and v.is_primary""", (s["id"],)).fetchall()
        ligados = ligar(anuncios, cartas)
        with conexao.transaction(), conexao.cursor() as cur:
            cur.executemany("""insert into source_mappings (variant_id, source, external_id, url, confidence, status, reason, checked_at)
                values (%s, 'yuyutei', %s, %s, 1, 'automatic', 'Número e nome idênticos na página da coleção.', now())
                on conflict (variant_id, source) do update set external_id = excluded.external_id, url = excluded.url, checked_at = now()
                where source_mappings.status = 'automatic'""", [(v, a.id_externo, a.url) for v, a in ligados.items()])
        run.somar("precos", gravar_precos(conexao, [leitura_jp(a, v, quando) for v, a in ligados.items() if a.em_estoque], cambio))
        run.somar("colecoes")
        run.somar("cartas_ligadas", len(ligados))
        run.somar("cartas_sem_par", len(cartas) - len(ligados))
