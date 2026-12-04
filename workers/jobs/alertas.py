"""Alertas de preço e selo, e envio das notificações."""
from __future__ import annotations

import os
import smtplib
from email.message import EmailMessage
from urllib.parse import quote

import httpx

from ..banco import Execucao
from ..config import carregar


def moeda(valor) -> str:
    return f"R$ {float(valor):,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")


def condicao(tipo: str, limite, preco, nivel: str | None, variacao_7) -> bool | None:
    """True se o alerta deve valer agora; None quando falta o dado (não dispara nem rearma)."""
    if tipo == "below":
        return None if preco is None else float(preco) <= float(limite)
    if tipo == "seal_green":
        return None if nivel is None else nivel == "Confiável"
    return None if variacao_7 is None else float(variacao_7) <= -float(limite) / 100


ACABAMENTOS = {"normal": "Normal", "holo": "Holo", "reverse": "Reverse holo", "firstedition": "1ª edição", "wpromo": "Promo W",
               "1st edition holo": "1ª edição holo"}


def mensagem(r: dict) -> tuple[str, str]:
    numero = f"{r['number']}/{r['official']}" if r.get("official") else r["number"]
    carta = f"{r['name']} {numero} · {r['set_name']} · {ACABAMENTOS.get(r['finish'], r['finish'])}"
    if r["kind"] == "below":
        texto = f"O preço está em {moeda(r['price_brl'])}, no seu limite de {moeda(r['threshold'])} ou abaixo dele."
    elif r["kind"] == "seal_green":
        texto = f"O selo passou para Confiável ({r['score']}/100). Preço: {moeda(r['price_brl'])}."
    else:
        queda = f"{abs(float(r['change_7'])) * 100:.1f}".replace(".", ",")
        texto = f"O preço caiu {queda}% em 7 dias e está em {moeda(r['price_brl'])}."
    aviso = "" if r["level"] == "Confiável" else f"\nSelo da carta: {r['level']}. Confira os motivos na página antes de comprar."
    return f"PokeDecks: {r['name']}", f"{carta}\n{texto}{aviso}"


def alertas(conexao, run: Execucao) -> None:
    """Dispara na passagem da condição e só rearma quando ela deixa de valer: não repete aviso todo dia."""
    endereco = os.getenv("SITE_URL", "").rstrip("/")
    for r in conexao.execute("""
            select a.*, m.price_brl, m.level, m.score, m.change_7, c.id as card_id, c.name, c.number, s.name as set_name, s.official, v.finish, p.email_alerts
            from alerts a join variant_market m using (variant_id) join card_variants v on v.id = a.variant_id
            join cards c on c.id = v.card_id join sets s on s.id = c.set_id left join profiles p using (user_id)
            where a.active""").fetchall():
        vale = condicao(r["kind"], r["threshold"], r["price_brl"], r["level"], r["change_7"])
        run.somar("avaliados")
        if vale is False and not r["armed"]:
            conexao.execute("update alerts set armed = true where id = %s", (r["id"],))
        if not vale or not r["armed"]:
            continue
        assunto, texto = mensagem(r)
        if endereco:
            texto += f"\n{endereco}/carta/{quote(r['card_id'].replace(':', '-', 1))}"
        with conexao.transaction():
            conexao.execute("update alerts set armed = false, last_fired_at = now() where id = %s", (r["id"],))
            conexao.execute("insert into alert_events (alert_id, user_id, message) values (%s, %s, %s)", (r["id"], r["user_id"], texto))
            if r["channel"] != "email" or r["email_alerts"] is not False:
                conexao.execute("insert into notification_outbox (user_id, channel, subject, body) values (%s, %s, %s, %s)",
                                (r["user_id"], r["channel"], assunto, texto))
        run.somar("disparados")


class CanalDesligado(RuntimeError):
    """Canal sem credencial configurada no servidor, ou sem destino no perfil do usuário."""


def enviar_email(destino: str, assunto: str, corpo: str) -> None:
    servidor = os.getenv("SMTP_HOST")
    if not servidor:
        raise CanalDesligado("SMTP não configurado.")
    carta = EmailMessage()
    carta["From"], carta["To"], carta["Subject"] = os.getenv("SMTP_FROM") or "PokeDecks <avisos@localhost>", destino, assunto
    carta.set_content(corpo)
    with smtplib.SMTP(servidor, int(os.getenv("SMTP_PORT") or "587"), timeout=20) as conexao:
        if os.getenv("SMTP_USER"):
            conexao.starttls()
            conexao.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        conexao.send_message(carta)


def enviar_telegram(destino: str | None, corpo: str) -> None:
    token = os.getenv("TELEGRAM_BOT_TOKEN")
    if not token or not destino:
        raise CanalDesligado("Telegram sem token no servidor ou sem chat no perfil.")
    try:
        httpx.post(f"https://api.telegram.org/bot{token}/sendMessage", json={"chat_id": destino, "text": corpo}, timeout=20).raise_for_status()
    except httpx.HTTPStatusError as erro:      # a URL leva o token: a mensagem original não pode ir para o banco
        raise RuntimeError(f"Telegram respondeu {erro.response.status_code}.") from None


def enviar_push(inscricoes: list[dict], assunto: str, corpo: str, remover) -> None:
    chave = os.getenv("VAPID_PRIVATE_KEY")
    if not chave or not inscricoes:
        raise CanalDesligado("Push sem chave VAPID ou sem aparelho inscrito.")
    import json
    from pywebpush import WebPushException, webpush      # dependência opcional: requirements-push.txt
    enviados = 0
    for i in inscricoes:
        try:
            webpush({"endpoint": i["endpoint"], "keys": {"p256dh": i["p256dh"], "auth": i["auth"]}},
                    json.dumps({"title": assunto, "body": corpo}), vapid_private_key=chave,
                    vapid_claims={"sub": os.getenv("VAPID_SUBJECT") or "mailto:avisos@localhost"})
            enviados += 1
        except WebPushException as erro:
            if erro.response is not None and erro.response.status_code in (404, 410):
                remover(i["endpoint"])
            else:
                raise
    if not enviados:
        raise CanalDesligado("Nenhum aparelho ativo.")


def notificar(conexao, run: Execucao) -> None:
    cfg = carregar("mercado")["notificacoes"]
    for r in conexao.execute("""
            select o.*, u.email, p.telegram_chat_id from notification_outbox o join auth.users u on u.id = o.user_id
            left join profiles p using (user_id) where o.status = 'queued' and o.attempts < %s order by o.id limit %s""",
            (cfg["tentativas"], cfg["por_execucao"])).fetchall():
        status, erro = "sent", None
        try:
            if r["channel"] == "email":
                enviar_email(r["email"], r["subject"], r["body"])
            elif r["channel"] == "telegram":
                enviar_telegram(r["telegram_chat_id"], r["body"])
            else:
                inscricoes = conexao.execute("select * from push_subscriptions where user_id = %s", (r["user_id"],)).fetchall()
                enviar_push(inscricoes, r["subject"], r["body"],
                            lambda e: conexao.execute("delete from push_subscriptions where endpoint = %s", (e,)))
        except CanalDesligado as falha:
            status, erro = "disabled", str(falha)
        except (OSError, smtplib.SMTPException, RuntimeError, httpx.HTTPError) as falha:
            # Falha temporária volta para a fila até o limite de tentativas.
            status = "failed" if r["attempts"] + 1 >= cfg["tentativas"] else "queued"
            erro = f"{type(falha).__name__}: {falha}"[:300]
        conexao.execute("""update notification_outbox set status = %s, error = %s, attempts = attempts + 1,
                           sent_at = case when %s = 'sent' then now() end where id = %s""", (status, erro, status, r["id"]))
        run.somar(status)
