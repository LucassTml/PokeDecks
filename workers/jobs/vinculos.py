"""Vínculos entre fontes: IDs do MYP, equivalentes japonês/internacional e sugestões por LLM."""
from __future__ import annotations

from psycopg.types.json import Json

from ..adapters.yuyutei import normalizar
from ..banco import Execucao
from ..config import carregar
from ..llm import LLMIndisponivel, ProvedorLLM, provedor


def myp(conexao, run: Execucao) -> None:
    """Semeia os IDs do MYP conferidos à mão (config/myp.toml). Uma revisão feita no admin nunca é sobrescrita."""
    for item in carregar("myp")["carta"]:
        variante = conexao.execute("select id from card_variants where card_id = %s and is_primary", (item["id"],)).fetchone()
        if not variante:
            run.somar("carta_ausente")
            continue
        conexao.execute("""insert into source_mappings (variant_id, source, external_id, url, confidence, status, reason, reviewed_at)
            values (%s, 'myp_cards', %s, %s, 1, 'approved', 'ID conferido manualmente no produto.', now()) on conflict do nothing""",
            (variante["id"], item["myp"], item["url"]))
        run.somar("vinculos")


def equivalentes(conexao, run: Execucao) -> None:
    """Sugere a carta internacional de cada carta japonesa rara. A arte não é comparada: tudo fica pendente de revisão.

    Pistas usadas: mesmas espécies, mesmo ilustrador, raridade equivalente e lançamento próximo.
    """
    minimo = carregar("mercado")["equivalentes"]
    linhas = conexao.execute("""
        select j.id as ja, p.id as pt, p.rarity_rank as peso_pt, j.rarity_rank as peso_ja, ps.release_date - js.release_date as dias,
               count(*) over (partition by j.id) as opcoes
        from cards j join sets js on js.id = j.set_id
        join cards p on p.language = 'pt' and p.dex = j.dex and p.illustrator = j.illustrator
        join sets ps on ps.id = p.set_id
        where j.language = 'ja' and j.dex <> '{}' and j.illustrator is not null
          and j.rarity_rank >= %(peso)s and p.rarity_rank >= %(peso)s and j.category is not distinct from p.category
          and ps.release_date - js.release_date between -45 and %(dias)s""",
        {"peso": minimo["raridade_minima"], "dias": minimo["dias_maximos"]}).fetchall()
    novos = []
    for r in linhas:
        confianca = 0.45 + (0.25 if r["opcoes"] == 1 else 0) + (0.15 if abs(r["peso_pt"] - r["peso_ja"]) <= 10 else 0) \
            + (0.10 if 0 <= r["dias"] <= 200 else 0)
        motivo = f"Mesma espécie e ilustrador; lançamento {r['dias']} dias depois; {r['opcoes']} candidata(s)."
        novos.append((r["ja"], r["pt"], round(confianca, 2), motivo))
    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("""insert into card_equivalents (ja_card_id, pt_card_id, confidence, reason) values (%s, %s, %s, %s)
            on conflict (ja_card_id, pt_card_id) do update set confidence = excluded.confidence, reason = excluded.reason
            where card_equivalents.status = 'pending'""", novos)
    run.contagens["sugestoes"] = len(novos)


INSTRUCOES = """Você ajuda a ligar uma carta de Pokémon TCG à página certa de uma loja.
Receba a carta e os candidatos e escolha o índice do candidato que é a MESMA carta (nome, coleção, número, idioma e acabamento).
Se nenhum servir ou houver dúvida real, devolva indice -1. Nunca estime preço. Justifique em uma frase curta em português."""
ESQUEMA = {"type": "object", "additionalProperties": False, "required": ["indice", "justificativa"],
           "properties": {"indice": {"type": "integer"}, "justificativa": {"type": "string"}}}


def sugerir(llm: ProvedorLLM, carta: dict, candidatos: list[dict]) -> tuple[dict | None, str]:
    resposta = llm.responder(INSTRUCOES, {"carta": carta, "candidatos": candidatos}, ESQUEMA)
    indice, justificativa = resposta.get("indice"), str(resposta.get("justificativa", ""))[:300]
    escolhido = candidatos[indice] if isinstance(indice, int) and 0 <= indice < len(candidatos) else None
    return escolhido, justificativa


def mapear_llm(conexao, run: Execucao, *, limite: int = 50) -> None:
    """Escolhe entre os candidatos já encontrados. O vínculo continua pendente até um admin aprovar."""
    try:
        llm = provedor()
    except LLMIndisponivel as erro:
        run.parcial(str(erro))
        return
    for r in conexao.execute("""
            select m.variant_id, m.source, m.candidates, c.name, c.number, c.language, s.name as colecao, v.finish
            from source_mappings m join card_variants v on v.id = m.variant_id join cards c on c.id = v.card_id join sets s on s.id = c.set_id
            where m.status = 'pending' and jsonb_array_length(m.candidates) > 1 order by m.checked_at limit %s""", (limite,)).fetchall():
        carta = {k: r[k] for k in ("name", "number", "language", "colecao", "finish")}
        try:
            escolhido, justificativa = sugerir(llm, carta, r["candidates"])
        except LLMIndisponivel as erro:
            run.parcial(str(erro))
            return
        run.somar("sugeridos" if escolhido else "sem_escolha")
        conexao.execute("""update source_mappings set url = coalesce(%s, url), reason = %s, candidates = %s
                           where variant_id = %s and source = %s and status = 'pending'""",
                        (escolhido and escolhido["url"], f"Sugestão da IA: {justificativa}", Json(r["candidates"]), r["variant_id"], r["source"]))
