import gzip
import io
from datetime import datetime, timezone
from decimal import Decimal
from email.message import Message
from pathlib import Path

import pytest

from workers.liga import (
    BASE_URL, Candidate, CardIdentity, LigaAdapter, LigaBlocked, LigaLayoutError,
    match_card, parse_candidates, parse_prices, search_url,
)


FIXTURES = Path(__file__).parent / "fixtures" / "liga"
INSTANT = datetime(2026, 12, 3, 18, tzinfo=timezone.utc)
CARD = CardIdentity("Pikachu ex", "sv01", "25", "pt", "holo")
URL = BASE_URL + "?view=cards/card&card=Pikachu+ex&ed=sv01"


def test_quoted_lookup_and_search_results():
    assert "card=Mr.+Mime+%26+Cia" in search_url("Mr. Mime & Cia")
    candidates = parse_candidates((FIXTURES / "search.html").read_bytes())
    assert len(candidates) == 1
    assert candidates[0].identity == CardIdentity("Pikachu", number="025/190")
    partial = match_card(CardIdentity("Pikachu", "S12a", "25", "ja", "holo"), candidates)
    assert partial.status == "pending" and partial.candidate is candidates[0]


def test_unique_exact_match_and_conflicts():
    exact = Candidate(CardIdentity("Pikachu-EX", "SV01", "025/198", "pt", "holo"), URL)
    other = Candidate(CardIdentity("Pikachu", "sv01", "25", "pt", "holo"), URL + "&id=2")
    wrong = Candidate(CardIdentity("Pikachu ex", "sv01", "25", "ja", "holo"), URL + "&id=3")
    assert match_card(CARD, [other, exact, wrong]).status == "automatic"
    assert match_card(CARD, [exact, Candidate(exact.identity, URL + "&id=4")]).candidate is None
    assert match_card(CARD, [other]).status == "pending"
    assert match_card(CARD, [wrong]).candidate is None
    assert match_card(CARD, [Candidate(CARD, "https://example.com")]).candidate is None


def test_reads_native_currency_and_preserves_absent_fields():
    labels = parse_prices((FIXTURES / "labels.html").read_bytes(), INSTANT)
    assert labels.average == Decimal("1100.30") and labels.offers_count is None
    assert labels.captured_at == INSTANT and labels.currency == "BRL"
    body = (FIXTURES / "aggregate.html").read_bytes()
    aggregate = parse_prices(body, INSTANT)
    assert (aggregate.minimum, aggregate.maximum, aggregate.offers_count) == (Decimal("19.99"), Decimal("31.50"), 3)
    assert aggregate.average is None
    for invalid in (body.replace(b"BRL", b"USD"), body.replace(b"19.99", b"299.00"), b"<h1>Ops</h1>"):
        with pytest.raises(LigaLayoutError):
            parse_prices(invalid, INSTANT)


class FakeResponse(io.BytesIO):
    def __init__(self, body, status=200, **headers):
        super().__init__(body)
        self.status = status
        self.headers = Message()
        for key, value in headers.items():
            self.headers[key] = value


def test_challenge_stops_batch_and_saves_raw(tmp_path, monkeypatch):
    adapter = LigaAdapter(tmp_path)
    called = []

    def challenge(request, timeout):
        called.append(request.full_url)
        return FakeResponse((FIXTURES / "block.html").read_bytes(), 403, **{"Cf-Mitigated": "challenge"})

    monkeypatch.setattr(adapter.opener, "open", challenge)
    with pytest.raises(LigaBlocked, match="403"):
        adapter.search_candidates(CARD)
    with pytest.raises(LigaBlocked):
        adapter.fetch_prices(URL)
    assert called == [BASE_URL + "robots.txt"]
    (raw,) = tmp_path.rglob("*.gz")
    assert gzip.decompress(raw.read_bytes()) == (FIXTURES / "block.html").read_bytes()


def test_robots_wildcard_prevents_request(tmp_path, monkeypatch):
    adapter = LigaAdapter(tmp_path)
    called = []

    def robots(request, timeout):
        called.append(request.full_url)
        return FakeResponse(b"User-agent: *\nDisallow: /*view=cards/card*\n")

    monkeypatch.setattr(adapter.opener, "open", robots)
    with pytest.raises(LigaBlocked, match="proibida"):
        adapter.fetch_prices(URL)
    assert called == [BASE_URL + "robots.txt"]


def test_backoff_preserves_capture_and_respects_retry_after(tmp_path, monkeypatch):
    adapter = LigaAdapter(tmp_path)
    responses = iter([
        FakeResponse(b"User-agent: *\nAllow: /\nCrawl-delay: 8"),
        FakeResponse(b"Too many requests", 429, **{"Retry-After": "12"}),
        FakeResponse((FIXTURES / "labels.html").read_bytes()),
    ])
    delays = []
    monkeypatch.setattr("workers.liga.time.sleep", delays.append)
    monkeypatch.setattr("workers.liga.time.monotonic", lambda: 0)
    monkeypatch.setattr(adapter.opener, "open", lambda request, timeout: next(responses))
    assert adapter.fetch_prices(URL).average == Decimal("1100.30")
    assert delays == [0.0, 8.0, 12.0]
    assert len(list(tmp_path.rglob("*.gz"))) == 3


def test_fails_closed_on_unusable_robots_and_off_domain_urls(tmp_path, monkeypatch):
    adapter = LigaAdapter(tmp_path)
    monkeypatch.setattr(adapter.opener, "open", lambda *a, **kw: FakeResponse(b"<html>Login</html>"))
    with pytest.raises(ValueError, match="origem"):
        adapter.fetch_prices("https://example.org/?view=cards/card")
    with pytest.raises(LigaBlocked, match="robots.txt"):
        adapter.check_access()
