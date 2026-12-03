"""Coleta de páginas públicas e correspondências da Liga Pokémon."""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import re
import time
import tomllib
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from difflib import SequenceMatcher
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Iterable, Literal
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from bs4 import BeautifulSoup
from protego import Protego


BASE_URL = "https://www.ligapokemon.com.br/"
with Path(__file__).with_suffix(".toml").open("rb") as config_file:
    CONFIG = tomllib.load(config_file)


class LigaBlocked(RuntimeError):
    """A fonte impediu a coleta e o lote deve parar."""


class LigaLayoutError(ValueError):
    """Página sem dados de preço identificáveis com segurança."""


@dataclass(frozen=True)
class CardIdentity:
    name: str
    set_id: str = ""
    number: str = ""
    language: str = ""
    finish: str = ""


@dataclass(frozen=True)
class Candidate:
    identity: CardIdentity
    url: str


@dataclass(frozen=True)
class Match:
    status: Literal["automatic", "pending"]
    confidence: float
    candidate: Candidate | None


@dataclass(frozen=True)
class PriceReading:
    captured_at: datetime
    minimum: Decimal | None
    average: Decimal | None
    maximum: Decimal | None
    offers_count: int | None = None
    currency: str = "BRL"


def search_url(name: str) -> str:
    return BASE_URL + "?" + urlencode({"view": "cards/search", "card": name})


def _safe_url(url: str) -> bool:
    parts = urlsplit(url)
    return parts.scheme == "https" and parts.netloc.lower() == "www.ligapokemon.com.br"


def _normalize(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value.casefold())
    return "".join(ch for ch in folded if ch.isalnum() or ch in "♀♂")


def _number(value: str) -> str:
    local = value.split("/")[0].strip()
    if local.isascii() and local.isdigit():
        return str(int(local))
    return _normalize(local)


def match_card(card: CardIdentity, candidates: Iterable[Candidate]) -> Match:
    exact: dict[str, Candidate] = {}
    suggestions: list[tuple[float, Candidate]] = []
    for item in candidates:
        if not _safe_url(item.url):
            continue
        other = item.identity
        keys = [
            (_normalize(card.set_id), _normalize(other.set_id)),
            (_number(card.number), _number(other.number)),
            (_normalize(card.language), _normalize(other.language)),
            (_normalize(card.finish), _normalize(other.finish)),
        ]
        if any(left and right and left != right for left, right in keys):
            continue
        left, right = _normalize(card.name), _normalize(other.name)
        if not left or not right:
            continue
        if left == right and all(a and a == b for a, b in keys):
            exact[item.url] = item
        else:
            ratio = SequenceMatcher(None, left, right, autojunk=False).ratio()
            if ratio >= CONFIG["matching"]["minimum_fuzzy_ratio"]:
                complete = sum(1 for a, b in keys if a and b)
                suggestions.append((ratio * (1 + complete) / (1 + len(keys)), item))
    if len(exact) == 1:
        return Match("automatic", 1.0, next(iter(exact.values())))
    if exact:
        return Match("pending", 1.0, None)
    if not suggestions:
        return Match("pending", 0.0, None)
    score, best = max(suggestions, key=lambda entry: entry[0])
    tied_urls = {candidate.url for weight, candidate in suggestions if weight == score}
    return Match("pending", round(score, 4), best if len(tied_urls) == 1 else None)


def parse_candidates(html: bytes) -> list[Candidate]:
    soup = BeautifulSoup(html, "html.parser")
    results: dict[str, Candidate] = {}
    for link in soup.find_all("a", href=True):
        url = urljoin(BASE_URL, link["href"])
        if not _safe_url(url):
            continue
        query = parse_qs(urlsplit(url).query)
        if query.get("view") != ["cards/card"]:
            continue
        label = next(iter(query.get("card", [])), "") or link.get_text(" ", strip=True)
        if not label:
            continue
        match = re.search(r"\s*\(([A-Za-z0-9-]+/[A-Za-z0-9-]+)\)\s*$", label)
        number = match.group(1) if match else link.get("data-number", "")
        name = label[:match.start()].strip() if match else label.strip()
        identity = CardIdentity(
            name, link.get("data-set", ""), number,
            link.get("data-language", ""), link.get("data-finish", ""),
        )
        results[url] = Candidate(identity, url)
    return list(results.values())


def _decimal(value: object) -> Decimal | None:
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    return number if number.is_finite() and number > 0 else None


def _brl_label(text: str) -> Decimal | None:
    match = re.fullmatch(r"\s*R\$\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})\s*", text)
    if not match:
        return None
    return _decimal(match[1].replace(".", "") + "." + match[2])


def _products(document: object) -> Iterable[dict]:
    if isinstance(document, list):
        for item in document:
            yield from _products(item)
    if isinstance(document, dict):
        types = document.get("@type", [])
        if "Product" in (types if isinstance(types, list) else [types]):
            yield document
        if "@graph" in document:
            yield from _products(document["@graph"])


def parse_prices(html: bytes, captured_at: datetime) -> PriceReading:
    soup = BeautifulSoup(html, "html.parser")
    prices = []
    for dom_id in ("precos-menor", "precos-medio", "precos-maior"):
        elements = soup.find_all(id=dom_id)
        if len(elements) > 1:
            raise LigaLayoutError("A página tem várias tabelas de preço.")
        prices.append(_brl_label(elements[0].get_text(" ", strip=True)) if elements else None)
    minimum, average, maximum = prices
    count = None
    if not any(prices):
        products = []
        for script in soup.find_all("script", type="application/ld+json"):
            try:
                products.extend(_products(json.loads(script.get_text())))
            except json.JSONDecodeError:
                continue
        if len(products) == 1:
            offer = products[0].get("offers")
            if isinstance(offer, dict) and offer.get("priceCurrency") == "BRL":
                if offer.get("@type") == "AggregateOffer":
                    minimum, maximum = _decimal(offer.get("lowPrice")), _decimal(offer.get("highPrice"))
                    raw_count = str(offer.get("offerCount", ""))
                    count = int(raw_count) if raw_count.isascii() and raw_count.isdigit() else None
                elif offer.get("@type") == "Offer":
                    minimum = _decimal(offer.get("price"))
                    count = 1 if minimum is not None else None
    present = [price for price in (minimum, average, maximum) if price is not None]
    if not present or present != sorted(present) or count == 0:
        raise LigaLayoutError("Sem preço de anúncio em reais identificável para este produto.")
    return PriceReading(captured_at, minimum, average, maximum, count)


class _NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class LigaAdapter:
    def __init__(self, raw_dir: Path | str):
        self.raw_dir = Path(raw_dir)
        self.network = CONFIG["network"]
        self.user_agent = self.network["user_agent"]
        configured = float(os.getenv("LIGA_INTERVAL_SECONDS", self.network["interval_seconds"]))
        self.interval = max(configured, 2.0)
        self.opener = build_opener(_NoRedirects())
        self.rules: Protego | None = None
        self.blocked: str | None = None
        self.next_request = 0.0

    def _block(self, reason: str) -> None:
        self.blocked = reason
        raise LigaBlocked(reason)

    def _archive(self, url: str, body: bytes, status: int, captured_at: datetime) -> None:
        stamp = captured_at.strftime("%Y%m%dT%H%M%S%fZ")
        folder = self.raw_dir / "liga" / stamp[:8]
        folder.mkdir(parents=True, exist_ok=True)
        digest = hashlib.sha256(url.encode()).hexdigest()[:20]
        prefix = folder / f"{stamp}-{digest}-{status}"
        with gzip.open(prefix.with_suffix(".gz"), "wb") as archive:
            archive.write(body)
        metadata = {"url": url, "status": status, "captured_at": captured_at.isoformat()}
        prefix.with_suffix(".json").write_text(json.dumps(metadata), encoding="utf-8")

    def _request(self, url: str) -> tuple[bytes, datetime, int]:
        if self.blocked:
            raise LigaBlocked(self.blocked)
        for attempt in range(self.network["attempts"]):
            time.sleep(max(0.0, self.next_request - time.monotonic()))
            request = Request(url, headers={"User-Agent": self.user_agent})
            try:
                response = self.opener.open(request, timeout=self.network["timeout_seconds"])
            except HTTPError as error:
                response = error
            with response:
                status = response.status
                headers = response.headers
                captured_at = datetime.now(timezone.utc)
                body = response.read(self.network["max_body_bytes"] + 1)
            self.next_request = time.monotonic() + self.interval
            if len(body) > self.network["max_body_bytes"]:
                self._block("A resposta excedeu o limite de tamanho configurado.")
            self._archive(url, body, status, captured_at)
            preview = body[:50000].lower()
            if status in (401, 403) or headers.get("Cf-Mitigated") == "challenge" or any(
                marker in preview for marker in (b"<title>just a moment", b"/cdn-cgi/challenge-platform/")
            ):
                self._block(f"Liga bloqueou a consulta (HTTP {status}). Coleta interrompida.")
            if status != 429 and not 500 <= status < 600:
                return body, captured_at, status
            if attempt + 1 < self.network["attempts"]:
                delay = self.network["backoff_seconds"] * 2**attempt
                retry_after = headers.get("Retry-After", "")
                if retry_after:
                    try:
                        wait = float(retry_after) if retry_after.isdigit() else (
                            parsedate_to_datetime(retry_after) - captured_at
                        ).total_seconds()
                    except (TypeError, ValueError, OverflowError):
                        wait = 0
                    delay = max(delay, wait)
                if delay > self.network["max_retry_after_seconds"]:
                    self._block(f"Liga solicitou aguardar {delay:.0f} s. Retomar em outro job.")
                self.next_request = time.monotonic() + max(delay, self.interval)
        raise RuntimeError(f"Liga indisponível após {self.network['attempts']} tentativas (HTTP {status}).")

    def check_access(self) -> None:
        if self.blocked:
            raise LigaBlocked(self.blocked)
        if self.rules is not None:
            return
        body, _, status = self._request(urljoin(BASE_URL, "robots.txt"))
        if status == 404:
            rules_text = ""
        elif status == 200 and not body.lstrip().startswith(b"<"):
            rules_text = body.decode("utf-8-sig", errors="replace")
        else:
            self._block(f"robots.txt da Liga indisponível (HTTP {status}).")
        self.rules = Protego.parse(rules_text)
        delay = self.rules.crawl_delay(self.user_agent)
        if delay is not None:
            self.interval = max(self.interval, float(delay))
        rate = self.rules.request_rate(self.user_agent)
        if rate and rate.requests:
            self.interval = max(self.interval, rate.seconds / rate.requests)
        self.next_request = max(self.next_request, time.monotonic() + self.interval)

    def _page(self, url: str) -> tuple[bytes, datetime]:
        if not _safe_url(url):
            raise ValueError("URL fora da origem HTTPS da Liga Pokémon.")
        self.check_access()
        if not self.rules.can_fetch(url, self.user_agent):
            self._block("A rota está proibida pelo robots.txt da Liga.")
        body, instant, status = self._request(url)
        if status != 200:
            raise RuntimeError(f"Página da Liga indisponível (HTTP {status}).")
        return body, instant

    def search_candidates(self, card: CardIdentity) -> list[Candidate]:
        body, _ = self._page(search_url(card.name))
        return parse_candidates(body)

    def fetch_prices(self, url: str) -> PriceReading:
        if parse_qs(urlsplit(url).query).get("view") != ["cards/card"]:
            raise ValueError("O preço requer uma página de carta confirmada na Liga.")
        body, captured_at = self._page(url)
        return parse_prices(body, captured_at)


def sync_liga(connection, raw_dir: Path | str, *, priority: bool = False, limit: int | None = None) -> dict:
    """Processa a fila do recorte. O chamador registra o resultado em job_runs."""
    from psycopg.rows import dict_row

    cfg = CONFIG["rotation"]
    max_rows = cfg["batch_size"] if limit is None else limit
    if max_rows < 1:
        raise ValueError("O tamanho do lote deve ser positivo.")
    hours = cfg["priority_hours"] if priority else cfg["standard_hours"]
    set_ids = [f"{language}:{code}" for language, codes in CONFIG["scope"].items() for code in codes]
    with connection.transaction(), connection.cursor(row_factory=dict_row) as cur:
        cur.execute("""
            insert into source_mappings (variant_id,source,status)
            select v.id,'liga','pending' from card_variants v join cards c on c.id=v.card_id
            where c.set_id=any(%s)
            on conflict (variant_id,source) do nothing
        """, (set_ids,))
        created = cur.rowcount
        cur.execute("""
            select m.variant_id,m.status,m.url,c.name,c.number,c.language,c.set_id,v.finish
            from source_mappings m join card_variants v on v.id=m.variant_id
            join cards c on c.id=v.card_id
            where m.source='liga' and c.set_id=any(%s)
              and (m.checked_at is null or m.checked_at <= now()-(%s * interval '1 hour'))
              and (not %s or exists (select 1 from holdings h where h.variant_id=v.id))
            order by m.checked_at nulls first,c.id,v.finish limit %s
        """, (set_ids, hours, priority, max_rows))
        queue = cur.fetchall()

    counts = {"created": created, "checked": 0, "snapshots": 0, "pending": 0, "without_price": 0}
    adapter = LigaAdapter(raw_dir)
    adapter.check_access()
    searches: dict[str, list[Candidate]] = {}
    for row in queue:
        url = row["url"]
        if row["status"] == "pending":
            identity = CardIdentity(
                row["name"], row["set_id"].split(":", 1)[-1], row["number"], row["language"], row["finish"],
            )
            if identity.name not in searches:
                searches[identity.name] = adapter.search_candidates(identity)
            match = match_card(identity, searches[identity.name])
            url = match.candidate.url if match.candidate else None
            with connection.transaction(), connection.cursor() as cur:
                cur.execute("""
                    update source_mappings set status=%s,confidence=%s,url=%s,checked_at=now()
                    where variant_id=%s and source='liga' and status='pending'
                """, (match.status, match.confidence, url, row["variant_id"]))
                if not cur.rowcount:
                    continue
            if match.status == "pending":
                counts["pending"] += 1
                counts["checked"] += 1
                continue
        try:
            if not url:
                raise LigaLayoutError("Vínculo sem URL de carta.")
            reading = adapter.fetch_prices(url)
        except LigaLayoutError:
            reading = None
        with connection.transaction(), connection.cursor() as cur:
            # O revisor pode alterar a URL enquanto a página está sendo consultada.
            cur.execute("""
                update source_mappings set checked_at=now()
                where variant_id=%s and source='liga' and status in ('automatic','approved')
                and url is not distinct from %s
            """, (row["variant_id"], url))
            if not cur.rowcount:
                continue
            counts["checked"] += 1
            if reading is None or (reading.average is None and reading.minimum is None):
                counts["without_price"] += 1
                continue
            cur.execute("""
                insert into price_snapshots
                (variant_id,source,condition,captured_at,currency,minimum,average,maximum,
                 offers,brl,rate,min_brl,max_brl)
                values (%s,'liga','unspecified',%s,'BRL',%s,%s,%s,%s,%s,1,%s,%s)
                on conflict do nothing
            """, (
                row["variant_id"], reading.captured_at, reading.minimum, reading.average, reading.maximum,
                reading.offers_count, reading.average or reading.minimum, reading.minimum, reading.maximum,
            ))
            counts["snapshots"] += cur.rowcount
    return counts
