"""Camada analítica: retrato atual, selo, preço justo, oportunidades, guia de compra, índices, curva e carteiras."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from statistics import median
from zoneinfo import ZoneInfo

from psycopg.types.json import Json

from ..analise.carteira import patrimonio_diario
from ..analise.compras import guia, queda_esperada
from ..analise.preco_justo import custo_importacao, preco_justo
from ..analise.selo import Sinais, avaliar
from ..analise.series import curva_de_lancamento, indice_encadeado
from ..banco import Execucao
from ..config import carregar

BRASILIA = ZoneInfo("America/Sao_Paulo")
LOTE = 1500


def _f(valor) -> float | None:
    return None if valor is None else float(valor)


def _na_data(serie: list[tuple[date, float]], dia: date, folga: int) -> float | None:
    anteriores = [p for d, p in serie if dia - timedelta(days=folga) <= d <= dia]
    return anteriores[-1] if anteriores else None


def _variacao(serie: list[tuple[date, float]], dias: int, folga: int) -> float | None:
    if not serie:
        return None
    antes = _na_data(serie, serie[-1][0] - timedelta(days=dias), folga)
    return serie[-1][1] / antes - 1 if antes else None


def _agrupar(linhas, *campos):
    grupos = defaultdict(list)
    for r in linhas:
        grupos[tuple(r[c] for c in campos) if len(campos) > 1 else r[campos[0]]].append(r)
    return grupos


def metricas(conexao, run: Execucao, *, variantes: list[str] | None = None) -> None:
    agora, cfg = datetime.now(timezone.utc), carregar("mercado")
    hoje = agora.astimezone(BRASILIA).date()
    ids = variantes or [r["id"] for r in conexao.execute("""
        select v.id from card_variants v where exists (select 1 from price_snapshots p where p.variant_id = v.id) order by 1""").fetchall()]
    for inicio in range(0, len(ids), LOTE):
        _metricas_do_lote(conexao, run, ids[inicio:inicio + LOTE], agora, hoje, cfg)
    if variantes is None:
        oportunidades(conexao, run)
    guias(conexao, run, variantes=variantes)


def _metricas_do_lote(conexao, run: Execucao, lote: list[str], agora: datetime, hoje: date, cfg: dict) -> None:
    lancamentos = {r["id"]: r["release_date"] for r in conexao.execute("""
        select v.id, s.release_date from card_variants v join cards c on c.id = v.card_id join sets s on s.id = c.set_id
        where v.id = any (%s)""", (lote,)).fetchall()}
    diarios = _agrupar(conexao.execute("""
        select variant_id, source, day, brl from daily_prices where variant_id = any (%s) and captured_at > now() - interval '45 days'
          and kind <> 'vendido' order by day""", (lote,)).fetchall(), "variant_id", "source")
    ultimos = _agrupar(conexao.execute("""
        select distinct on (variant_id, source) variant_id, source, kind, brl, min_brl, max_brl, offers, sellers, top_seller_share, captured_at
        from price_snapshots where variant_id = any (%s) and kind <> 'vendido' and condition = 'unspecified'
        order by variant_id, source, captured_at desc""", (lote,)).fetchall(), "variant_id")
    # Anúncios da Liga em estado quase novo, lidos na página da carta: alimentam os sinais de vendedores e dispersão.
    anuncios = {r["variant_id"]: r for r in conexao.execute("""
        select distinct on (variant_id) variant_id, min_brl, max_brl, offers, sellers, top_seller_share, captured_at from price_snapshots
        where variant_id = any (%s) and source = 'liga' and condition = 'NM' and captured_at > now() - make_interval(days => %s)
        order by variant_id, captured_at desc""", (lote, cfg["fontes"]["anuncios_dias"])).fetchall()}
    resumos = {r["variant_id"]: r for r in conexao.execute("""
        select distinct on (variant_id) variant_id, brl, min_brl, offers, captured_at from price_snapshots
        where variant_id = any (%s) and source = 'liga' and kind = 'vendido' and condition = 'unspecified'
          and captured_at > now() - make_interval(days => %s)
        order by variant_id, captured_at desc""", (lote, cfg["fontes"]["vendidos_dias"])).fetchall()}
    leituras = {(r["variant_id"], r["source"]): r["n"] for r in conexao.execute("""
        select variant_id, source, count(distinct captured_at::date) as n from price_snapshots where variant_id = any (%s)
          and condition = 'unspecified' group by 1, 2""", (lote,)).fetchall()}
    vendas = _agrupar(conexao.execute("""
        select variant_id, sold_at, brl, quantity from sales where variant_id = any (%s) and sold_at > now() - interval '90 days'""",
        (lote,)).fetchall(), "variant_id")
    selos_antigos = {r["variant_id"]: r for r in conexao.execute("""
        select distinct on (variant_id) variant_id, source, score, level from reliability_scores where variant_id = any (%s)
        order by variant_id, day desc""", (lote,)).fetchall()}

    preferencia = cfg["fontes"]["preferencia"]
    validade = agora - timedelta(days=cfg["fontes"]["validade_dias"])
    retratos, justos, selos = [], [], []
    for variante in lote:
        por_fonte = {r["source"]: r for r in ultimos.get(variante, [])}
        # Prefere a Liga; uma fonte sem leitura recente só vale se for a única disponível.
        fonte = next((f for f in preferencia if f in por_fonte and por_fonte[f]["captured_at"] > validade), None) \
            or next((f for f in preferencia if f in por_fonte), None)
        if not fonte:
            continue
        atual = por_fonte[fonte]
        # O menor e o maior da Liga misturam estados de conservação: só os anúncios quase novos medem dispersão.
        detalhe = anuncios.get(variante) if fonte == "liga" else atual
        serie = [(r["day"], float(r["brl"])) for r in diarios.get((variante, fonte), [])]
        recentes = [p for d, p in serie if d >= hoje - timedelta(days=30)]
        externos = [float(por_fonte[f]["brl"]) for f in ("tcgplayer", "cardmarket")
                    if f in por_fonte and por_fonte[f]["captured_at"] > agora - timedelta(days=14)]
        internacional = median(externos) if externos else None
        # Sem nenhuma venda registrada, a fonte não informa vendas e o sinal fica desligado.
        lista_vendas = vendas.get(variante)
        ultimas = [v for v in lista_vendas or [] if v["sold_at"] > agora - timedelta(days=30)]
        vendas_30 = sum(v["quantity"] for v in ultimas) if lista_vendas else None
        resumo = resumos.get(variante) if fonte == "liga" else None
        selo = avaliar(Sinais(
            preco=float(atual["brl"]), capturado=atual["captured_at"], agora=agora, leituras=leituras.get((variante, fonte), 0),
            fonte=fonte, lancamento=lancamentos.get(variante), minimo=_f(detalhe and detalhe["min_brl"]),
            maximo=_f(detalhe and detalhe["max_brl"]), ofertas=detalhe and detalhe["offers"], vendedores=detalhe and detalhe["sellers"],
            maior_vendedor=_f(detalhe and detalhe["top_seller_share"]), vendas_30=vendas_30,
            mediana_vendas=median(float(v["brl"]) for v in ultimas) if ultimas else None,
            vendas_3m=resumo and resumo["offers"], media_vendas_3m=_f(resumo and resumo["brl"]),
            preco_7_dias=_na_data(serie, hoje - timedelta(days=7), 4), internacional=internacional))
        justo = preco_justo([((agora - v["sold_at"]).total_seconds() / 86400, float(v["brl"]), v["quantity"]) for v in lista_vendas or []],
                            internacional, resumo and (float(resumo["brl"]), resumo["offers"]))
        liga, japao = por_fonte.get("liga"), por_fonte.get("yuyutei")
        retratos.append((
            variante, fonte, atual["kind"], atual["brl"], atual["min_brl"], atual["max_brl"], atual["captured_at"],
            _variacao(serie, 7, 4), _variacao(serie, 30, 8), Json([round(p, 2) for p in recentes[-30:]]),
            liga and liga["min_brl"], liga and liga["brl"], internacional, japao and japao["brl"], justo and justo.valor,
            justo and justo.metodo, selo.score, selo.nivel, Json(selo.motivos), selo.parcial,
            median(recentes) if recentes else None, vendas_30, variante in anuncios and anuncios[variante]["min_brl"] or None,
            variante in anuncios and anuncios[variante]["captured_at"] or None,
            *((resumo["brl"], resumo["min_brl"], resumo["offers"], resumo["captured_at"]) if resumo else (None,) * 4)))
        if justo:
            justos.append((variante, hoje, justo.valor, justo.metodo, justo.vendas))
        antigo = selos_antigos.get(variante)
        # O histórico do selo guarda só as mudanças: é o que permite contar "passou de vermelho para verde".
        if not antigo or (antigo["score"], antigo["level"], antigo["source"]) != (selo.score, selo.nivel, fonte):
            selos.append((variante, fonte, hoje, selo.score, selo.nivel, Json(selo.motivos), Json(selo.desligados), selo.parcial))

    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("""
            insert into variant_market (variant_id, source, kind, price_brl, min_brl, max_brl, captured_at, change_7, change_30, sparkline,
              liga_min_brl, liga_avg_brl, international_brl, japan_brl, fair_brl, fair_method, score, level, reasons, partial, median_30, sales_30,
              liga_nm_min_brl, liga_nm_at, sold_90_avg_brl, sold_90_min_brl, sold_90_units, sold_90_at)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            on conflict (variant_id) do update set source = excluded.source, kind = excluded.kind, price_brl = excluded.price_brl,
              min_brl = excluded.min_brl, max_brl = excluded.max_brl, captured_at = excluded.captured_at, change_7 = excluded.change_7,
              change_30 = excluded.change_30, sparkline = excluded.sparkline, liga_min_brl = excluded.liga_min_brl,
              liga_avg_brl = excluded.liga_avg_brl, international_brl = excluded.international_brl, japan_brl = excluded.japan_brl,
              fair_brl = excluded.fair_brl, fair_method = excluded.fair_method, score = excluded.score, level = excluded.level,
              reasons = excluded.reasons, partial = excluded.partial, median_30 = excluded.median_30, sales_30 = excluded.sales_30,
              liga_nm_min_brl = excluded.liga_nm_min_brl, liga_nm_at = excluded.liga_nm_at,
              sold_90_avg_brl = excluded.sold_90_avg_brl, sold_90_min_brl = excluded.sold_90_min_brl,
              sold_90_units = excluded.sold_90_units, sold_90_at = excluded.sold_90_at, updated_at = now()""", retratos)
        cur.executemany("""insert into fair_prices (variant_id, day, brl, method, sales_used) values (%s, %s, %s, %s, %s)
            on conflict (variant_id, day) do update set brl = excluded.brl, method = excluded.method, sales_used = excluded.sales_used""", justos)
        cur.executemany("""insert into reliability_scores (variant_id, source, day, score, level, reasons, disabled, partial)
            values (%s, %s, %s, %s, %s, %s, %s, %s) on conflict (variant_id, source, day) do update set score = excluded.score,
              level = excluded.level, reasons = excluded.reasons, disabled = excluded.disabled, partial = excluded.partial""", selos)
    run.somar("variantes", len(retratos))
    run.somar("selos_alterados", len(selos))


def oportunidades(conexao, run: Execucao) -> None:
    cfg = carregar("mercado")
    compra, importar = cfg["boas_compras"], cfg["importacao"]
    minimo_vendas = carregar("selo")["limites"]["vendas_minimas"]
    linhas = []
    for r in conexao.execute("""
            select m.*, (select count(distinct captured_at::date) from price_snapshots p
                         where p.variant_id = m.variant_id and p.source = m.source) as leituras
            from variant_market m where m.level <> 'Não confiável' and m.score >= %s and m.price_brl >= %s""",
            (compra["score_minimo"], compra["preco_minimo"])).fetchall():
        justo, menor, liquidez = _f(r["fair_brl"]), _f(r["liga_nm_min_brl"]), None
        if (r["sales_30"] or 0) >= minimo_vendas:
            liquidez = f"{r['sales_30']} vendas em 30 dias"
        elif (r["sold_90_units"] or 0) >= compra["vendas_3m_minimas"]:
            # A média vendida pode incluir carta graduada: vale o menor entre ela e a média anunciada.
            liquidez, justo = f"mais de {r['sold_90_units']} vendas em 3 meses", justo and min(justo, _f(r["liga_avg_brl"]) or justo)
        if menor and justo and liquidez and menor >= compra["preco_minimo"]:
            desconto = 1 - menor / justo
            if desconto >= compra["desconto_minimo"]:
                linhas.append((r["variant_id"], "compra", "liga", menor, justo, desconto,
                               f"Menor preço quase nova na Liga {desconto:.0%} abaixo do preço justo, com {liquidez}"))
        preco, referencia = _f(r["price_brl"]), _f(r["median_30"])
        if referencia and r["leituras"] >= compra["leituras_minimas"]:
            desconto = 1 - preco / referencia
            if desconto >= compra["desconto_minimo"] and r["source"] == "liga":
                linhas.append((r["variant_id"], "queda_liga", "liga", preco, referencia, desconto,
                               f"Média dos anúncios na Liga {desconto:.0%} abaixo da mediana de 30 dias"))
            elif desconto >= compra["desconto_minimo"]:
                linhas.append((r["variant_id"], "queda_referencia", r["source"], preco, referencia, desconto,
                               f"Referência internacional {desconto:.0%} abaixo da mediana de 30 dias"))
        brasil, fora = _f(r["liga_avg_brl"]), _f(r["japan_brl"]) or _f(r["international_brl"])
        if brasil and fora and brasil >= importar["preco_minimo"]:
            custo = custo_importacao(fora)
            vantagem = 1 - custo / brasil
            if vantagem >= importar["vantagem_minima"]:
                linhas.append((r["variant_id"], "importacao", "yuyutei" if r["japan_brl"] else "internacional", custo, brasil, vantagem,
                               f"Importar sairia {vantagem:.0%} mais barato que a média da Liga, com frete, imposto e taxa estimados"))
    with conexao.transaction(), conexao.cursor() as cur:
        cur.execute("delete from opportunities")
        cur.executemany("""insert into opportunities (variant_id, kind, source, price_brl, reference_brl, discount, reason)
                           values (%s, %s, %s, %s, %s, %s, %s)""", linhas)
    run.contagens["oportunidades"] = len(linhas)


def guias(conexao, run: Execucao, *, variantes: list[str] | None = None) -> None:
    """Guia de compra de cada carta (página Comprar). Com `variantes`, recalcula só essas, depois de uma leitura."""
    cfg, curva_cfg = carregar("mercado")["compras"], carregar("mercado")["curva"]
    cfg = cfg | {"leituras_minimas": carregar("mercado")["boas_compras"]["leituras_minimas"]}
    agora = datetime.now(timezone.utc)
    hoje = agora.astimezone(BRASILIA).date()
    curvas: dict[tuple[str, str], dict[int, float]] = defaultdict(dict)
    for p in conexao.execute("select * from launch_curves where sets >= %s", (curva_cfg["colecoes_minimas"],)).fetchall():
        curvas[(p["language"], p["rarity"])][p["day_offset"]] = float(p["median_ratio"])
    linhas = []
    for r in conexao.execute("""
            with dias as (
              select p.variant_id, (p.captured_at at time zone 'America/Sao_Paulo')::date, min(p.min_brl) as menor
              from price_snapshots p where p.source = 'liga' and p.kind = 'pedido' and p.condition = 'unspecified'
                and p.min_brl is not null and p.captured_at > now() - interval '30 days'
                and (%(todas)s or p.variant_id = any (%(ids)s)) group by 1, 2),
            mediana as (select variant_id, count(*) as leituras, percentile_cont(0.5) within group (order by menor) as valor
                        from dias group by 1)
            select m.*, c.language, c.rarity, s.release_date, coalesce(x.leituras, 0) as leituras, x.valor as liga_min_mediana_30
            from variant_market m join card_variants v on v.id = m.variant_id join cards c on c.id = v.card_id
            join sets s on s.id = c.set_id left join mediana x on x.variant_id = m.variant_id
            where %(todas)s or m.variant_id = any (%(ids)s)""",
            {"todas": variantes is None, "ids": variantes or []}).fetchall():
        g = guia(r, r["leituras"], agora, cfg)
        dia = (hoje - r["release_date"]).days if r["release_date"] else None
        nova = dia is not None and 0 <= dia <= curva_cfg["janela_dias"]
        esperada = queda_esperada(curvas.get((r["language"], r["rarity"]), {}), dia) if nova else None
        espere = esperada is not None and esperada <= -cfg["queda_relevante"]
        linhas.append((r["variant_id"], g.atual, g.atual_tipo, g.atual_em, g.referencia, g.referencia_tipo, g.bom, g.situacao,
                       dia if nova else None, esperada, espere if nova else None))
        run.somar(f"guia_{g.situacao}")
    with conexao.transaction(), conexao.cursor() as cur:
        if variantes is None:
            cur.execute("delete from buy_guides")
        cur.executemany("""
            insert into buy_guides (variant_id, current_brl, current_kind, current_at, reference_brl, reference_kind, good_brl,
                                    status, launch_day, expected_change, wait)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            on conflict (variant_id) do update set current_brl = excluded.current_brl, current_kind = excluded.current_kind,
              current_at = excluded.current_at, reference_brl = excluded.reference_brl, reference_kind = excluded.reference_kind,
              good_brl = excluded.good_brl, status = excluded.status, launch_day = excluded.launch_day,
              expected_change = excluded.expected_change, wait = excluded.wait, updated_at = now()""", linhas)


def indices(conexao, run: Execucao) -> None:
    cfg = carregar("mercado")["indices"]
    inicio = date.today() - timedelta(days=cfg["dias"])
    membros = conexao.execute("""
        select v.id, c.set_id, s.name as set_name, s.language, s.series_id, s.series, m.price_brl, m.source
        from variant_market m join card_variants v on v.id = m.variant_id and v.is_primary join cards c on c.id = v.card_id
        join sets s on s.id = c.set_id where m.price_brl >= %s""", (cfg["preco_minimo"],)).fetchall()
    fontes = {m["id"]: m["source"] for m in membros}
    series = defaultdict(list)
    with conexao.transaction(), conexao.cursor(name="series_indices") as cur:
        cur.execute("select variant_id, source, day, brl from daily_prices where day >= %s and kind <> 'vendido' order by day", (inicio,))
        for r in cur:
            if fontes.get(r["variant_id"]) == r["source"]:
                series[r["variant_id"]].append((r["day"], float(r["brl"])))
    grupos: dict[str, tuple[str, list[str]]] = {}
    for m in membros:
        idioma = "PT" if m["language"] == "pt" else "JP"
        grupos.setdefault(f"set:{m['set_id']}", (m["set_name"], []))[1].append(m["id"])
        if m["series_id"]:
            grupos.setdefault(f"era:{m['language']}:{m['series_id']}", (f"{m['series']} ({idioma})", []))[1].append(m["id"])
    caras = sorted(membros, key=lambda m: m["price_brl"], reverse=True)[:cfg["top"]]
    grupos["top100"] = (f"Top {cfg['top']}", [m["id"] for m in caras])
    grupos["mercado:pt"] = ("Mercado nacional", [m["id"] for m in membros if m["language"] == "pt"])
    grupos["mercado:ja"] = ("Mercado japonês", [m["id"] for m in membros if m["language"] == "ja"])
    # Só datas em que houve leitura de boa parte do mercado: evita índice de um dia com meia dúzia de cartas.
    por_dia: dict[date, int] = defaultdict(int)
    for serie in series.values():
        for dia, _ in serie:
            por_dia[dia] += 1
    corte = max(por_dia.values(), default=0) * 0.3
    datas = [d for d, n in por_dia.items() if n >= corte]
    linhas = []
    for chave, (rotulo, ids) in grupos.items():
        for dia, valor, quantos in indice_encadeado({i: series[i] for i in ids if i in series}, datas, minimo=cfg["membros_minimos"]):
            linhas.append((chave, rotulo, dia, valor, quantos))
    with conexao.transaction(), conexao.cursor() as cur:
        cur.execute("delete from market_indices")
        cur.executemany("insert into market_indices (key, label, day, value, members) values (%s, %s, %s, %s, %s)", linhas)
    run.contagens.update(indices=len({linha[0] for linha in linhas}), pontos=len(linhas))


def curva(conexao, run: Execucao) -> None:
    """Curva típica depois do lançamento, em dólar para não misturar com a variação do câmbio."""
    dias, total = carregar("mercado")["curva"]["janela_dias"], 0
    for idioma in ("pt", "ja"):
        itens: dict[str, tuple] = {}
        for r in conexao.execute("""
                select p.variant_id, c.set_id, c.rarity, s.release_date, p.captured_at::date as dia, p.average
                from price_snapshots p join card_variants v on v.id = p.variant_id and v.is_primary join cards c on c.id = v.card_id
                join sets s on s.id = c.set_id
                where p.source = 'tcgplayer' and p.average is not null and c.language = %s and c.rarity is not null
                  and p.captured_at::date between s.release_date and s.release_date + %s
                order by p.captured_at""", (idioma, dias + 7)).fetchall():
            itens.setdefault(r["variant_id"], (r["set_id"], r["rarity"], r["release_date"], []))[3].append((r["dia"], float(r["average"])))
        pontos = curva_de_lancamento(itens.values())
        with conexao.transaction(), conexao.cursor() as cur:
            cur.execute("delete from launch_curves where language = %s", (idioma,))
            cur.executemany("""insert into launch_curves (language, rarity, day_offset, median_ratio, p25, p75, sample, sets)
                values (%s, %s, %s, %s, %s, %s, %s, %s)""",
                [(idioma, p["rarity"], p["day_offset"], p["median_ratio"], p["p25"], p["p75"], p["sample"], p["sets"]) for p in pontos])
        total += len(pontos)
    run.contagens["pontos"] = total


BASES = {"media": "p.brl", "minimo": "coalesce(p.min_brl, p.brl)"}


def carteiras(conexao, run: Execucao) -> None:
    hoje = datetime.now(BRASILIA).date()
    for usuario in conexao.execute("""select t.user_id, coalesce(p.valuation, 'media') as base from transactions t
                                      left join profiles p using (user_id) group by 1, 2""").fetchall():
        lancamentos = conexao.execute("select * from transactions where user_id = %s", (usuario["user_id"],)).fetchall()
        variantes = list({t["variant_id"] for t in lancamentos})
        mercado = conexao.execute("select variant_id, source, level from variant_market where variant_id = any (%s)", (variantes,)).fetchall()
        fontes = {m["variant_id"]: m["source"] for m in mercado}
        series: dict[str, list] = defaultdict(list)
        if usuario["base"] == "justo":
            consulta = "select variant_id, null as source, day, brl from fair_prices where variant_id = any (%s) order by day"
        else:
            consulta = f"""select p.variant_id, p.source, p.day, {BASES[usuario['base']]} as brl from daily_prices p
                           where p.variant_id = any (%s) and p.kind <> 'vendido' order by p.day"""
        for r in conexao.execute(consulta, (variantes,)).fetchall():
            if r["source"] is None or fontes.get(r["variant_id"]) == r["source"]:
                series[r["variant_id"]].append((r["day"], Decimal(r["brl"])))
        duvidosas = [m["variant_id"] for m in mercado if m["level"] == "Não confiável"]
        dias = patrimonio_diario(lancamentos, series, hoje, duvidosas)
        with conexao.transaction(), conexao.cursor() as cur:
            cur.execute("delete from portfolio_value_daily where user_id = %s", (usuario["user_id"],))
            cur.executemany("""insert into portfolio_value_daily (user_id, day, value, cost, missing, unreliable_value, gain)
                values (%s, %s, %s, %s, %s, %s, %s)""",
                [(usuario["user_id"], d.dia, round(d.valor, 2), round(d.custo, 2), d.sem_preco, round(d.nao_confiavel, 2), round(d.ganho, 2)) for d in dias])
        run.somar("carteiras")
