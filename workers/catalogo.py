"""Catálogo físico do TCGdex e conversão de referências pela PTAX de fechamento."""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import tempfile
import threading
import time
import tomllib
import unicodedata
from bisect import bisect_right
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from http.client import HTTPSConnection, HTTPException
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode, urlsplit

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.tcgdex.net/v2"
PTAX = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata"
DEFAULT_OUTPUT = ROOT / "apps/web/public/data/catalog.json"
SAMPLE = {"pt": ("me06", "me05", "me04", "30th", "sv03.5", "sv08"), "ja": ("S12a",)}
FEATURED = {
    "pt": {"sv03.5-199", "sv03.5-198", "sv03.5-200", "sv03.5-173", "sv03.5-166", "sv03.5-172",
           "sv03.5-168", "sv03.5-170", "sv03.5-202",
           "30th-149", "sv08-238", "sv08-239", "me04-122"},
    "ja": {"S12a-261", "S12a-262"},
}
CURRENCIES = ("USD", "EUR", "JPY")
with Path(__file__).with_suffix(".toml").open("rb") as config:
    RARITY_RULES = tomllib.load(config)["rarity"]


def write_atomic(path: Path, payload: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        temporary.write(payload)
        name = temporary.name
    try:
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


class SourceReader:
    """Guarda respostas brutas comprimidas por URL e conteúdo antes do processamento."""

    def __init__(self, raw: Path, *, cache_day: str | None = None):
        self.raw = raw
        self.day = cache_day or datetime.now(timezone.utc).date().isoformat()
        self.local = threading.local()

    def get(self, url: str) -> bytes:
        key = hashlib.sha256(url.encode()).hexdigest()
        pointer = self.raw / self.day / key
        if pointer.exists():
            return gzip.decompress((self.raw / "blobs" / pointer.read_text()).read_bytes())
        parts = urlsplit(url)
        request_path = parts.path + ("?" + parts.query if parts.query else "")
        connections = getattr(self.local, "connections", {})
        self.local.connections = connections
        for attempt in range(4):
            connection = connections.setdefault(parts.hostname, None)
            if connection is None:
                connection = HTTPSConnection(parts.hostname, timeout=35)
                connections[parts.hostname] = connection
            try:
                connection.request("GET", request_path, headers={
                    "User-Agent": "PokeDecks/1.0 (catalogo Pokemon TCG)",
                    "Accept-Encoding": "gzip",
                })
                response = connection.getresponse()
                body = response.read()
                if response.status == 200:
                    if response.getheader("Content-Encoding") == "gzip":
                        body = gzip.decompress(body)
                    digest = hashlib.sha256(body).hexdigest() + ".gz"
                    blob = self.raw / "blobs" / digest
                    if not blob.exists():
                        write_atomic(blob, gzip.compress(body, mtime=0))
                    write_atomic(pointer, digest.encode())
                    return body
                if response.status not in (429, 500, 502, 503, 504):
                    raise ValueError(f"Fonte {url} retornou HTTP {response.status}")
                retry = response.getheader("Retry-After", "")
                delay = int(retry) if retry.isdigit() else 2 ** attempt
                problem = RuntimeError(f"Fonte {url} retornou HTTP {response.status}")
            except (OSError, HTTPException) as error:
                delay = 2 ** attempt
                problem = error
            connection.close()
            connections[parts.hostname] = None
            if attempt == 3:
                raise problem
            time.sleep(delay)
        raise RuntimeError("Falha de leitura")

    def json(self, url: str) -> Any:
        return json.loads(self.get(url))


def fx_rates(reader: SourceReader, start: date, end: date) -> list[dict]:
    rates = []
    for currency in CURRENCIES:
        first = start
        while first <= end:
            last = min(end, first + timedelta(days=179))
            args = urlencode({
                "@moeda": f"'{currency}'", "@dataInicial": first.strftime("'%m-%d-%Y'"),
                "@dataFinalCotacao": last.strftime("'%m-%d-%Y'"), "$format": "json",
                "$filter": "tipoBoletim eq 'Fechamento'",
                "$select": "cotacaoVenda,dataHoraCotacao,tipoBoletim",
            }, safe="@$,'", quote_via=quote)
            endpoint = "CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)"
            for item in reader.json(f"{PTAX}/{endpoint}?{args}")["value"]:
                if item["tipoBoletim"] == "Fechamento" and item["cotacaoVenda"] > 0:
                    rates.append({"date": item["dataHoraCotacao"][:10], "currency": currency,
                                  "rate": item["cotacaoVenda"]})
            first = last + timedelta(days=1)
    return sorted(rates, key=lambda row: (row["currency"], row["date"]))


class FxHistory:
    def __init__(self, rows: list[dict]):
        self.rows = {key: sorted((r for r in rows if r["currency"] == key), key=lambda r: r["date"])
                     for key in CURRENCIES}
        self.days = {key: [r["date"] for r in group] for key, group in self.rows.items()}

    def on(self, currency: str, day: str) -> dict | None:
        index = bisect_right(self.days.get(currency, ()), day[:10]) - 1
        return self.rows[currency][index] if index >= 0 else None


def money(value: Any, rate: dict | None) -> float | None:
    if value is None or not rate:
        return None
    result = Decimal(str(value)) * Decimal(str(rate["rate"]))
    return float(result.quantize(Decimal(".01"), rounding=ROUND_HALF_UP))


def normalized(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text.casefold()) if not unicodedata.combining(c))


def rank(rarity: str | None) -> int:
    if not rarity:
        return 0
    label = normalized(rarity)
    for rule in RARITY_RULES:
        if any(label == term if len(term) <= 3 else term in label for term in rule["terms"]):
            return rule["weight"]
    return 0


def build_set(lang: str, item: dict) -> dict:
    return {"id": f"{lang}:{item['id']}", "tcgId": item["id"], "name": item["name"], "language": lang,
            "series": item["serie"]["name"], "releaseDate": item.get("releaseDate"),
            "total": item["cardCount"]["total"], "official": item["cardCount"]["official"],
            "logo": f"{item['logo']}.webp" if item.get("logo") else None}


def variant_label(item: dict) -> str:
    types = {"holofoil": "holo", "reverse-holofoil": "reverse", "1st edition holofoil": "1st edition holo"}
    key = normalized(item["type"])
    label = types.get(key, key)
    details = [item.get("foil"), item.get("edition"), item.get("pattern"), item.get("size")]
    tags = [str(v) for v in details if v and normalized(str(v)) not in {"padrao", "standard"}]
    stamp = item.get("stamp") or []
    tags.extend(stamp if isinstance(stamp, list) else [stamp])
    return " · ".join([label, *tags])


def provider_price(provider: str, data: dict, variant: str, values: dict, fx: FxHistory) -> dict | None:
    value = values.get("amount")
    if not data.get("updated") or not data.get("unit") or not value or value <= 0:
        return None
    date.fromisoformat(data["updated"][:10])
    rate = fx.on(data["unit"], data["updated"])
    return {"source": provider, "variant": variant, "currency": data["unit"], "amount": value,
            "brl": money(value, rate), "minBrl": money(values.get("low"), rate),
            "maxBrl": money(values.get("high"), rate), "updatedAt": data["updated"],
            "rate": rate["rate"] if rate else None, "rateDate": rate["date"] if rate else None,
            "avg7Brl": money(values.get("avg7"), rate), "avg30Brl": money(values.get("avg30"), rate),
            "min": values.get("low"), "max": values.get("high"), "metric": values["metric"],
            "productId": values.get("productId")}


def quotes(raw: dict, fx: FxHistory) -> tuple[list[str], list[dict]]:
    details = raw.get("variants_detailed") or []
    if not details:
        enabled = [v for v, present in (raw.get("variants") or {}).items() if present]
        details = [{"type": v, "pricing": raw.get("pricing")} for v in enabled]
    variants, prices = [], []
    for detail in details:
        label = variant_label(detail)
        if label in variants:
            # Os IDs detalhados diferenciam impressões que compartilham a mesma descrição.
            key = detail.get("variantId")
            if not key:
                continue
            label = f"{label} · {key}"
        variants.append(label)
        base = normalized(detail["type"])
        pricing = detail.get("pricing") or {}
        cm = pricing.get("cardmarket") or {}
        suffix = "-holo" if base in ("reverse", "reverse-holofoil") else ""
        avg = cm.get("avg" + suffix)
        cm_value = provider_price("Cardmarket", cm, label, {
            "amount": avg, "metric": "avg", "low": cm.get("low" + suffix),
            "avg7": cm.get("avg7" + suffix), "avg30": cm.get("avg30" + suffix),
            "productId": cm.get("idProduct"),
        }, fx)
        if cm_value:
            prices.append(cm_value)
        tc = pricing.get("tcgplayer") or {}
        keys = {"holo": ("holofoil", "holo"), "reverse": ("reverse-holofoil", "reverse"),
                "normal": ("normal",), "firstedition": ("1st-edition-normal",),
                "wpromo": ("holofoil",)}.get(base, (base,))
        for key in keys:
            values = tc.get(key)
            if not values:
                continue
            tc_value = provider_price("TCGplayer", tc, label, {
                "amount": values.get("marketPrice"), "low": values.get("lowPrice"),
                "high": values.get("highPrice"), "metric": "marketPrice", "productId": values.get("productId"),
            }, fx)
            if tc_value:
                prices.append(tc_value)
            break
    return variants, prices


def build_card(lang: str, set_id: str, raw: dict, fx: FxHistory) -> dict:
    rarity = raw.get("rarity")
    if rarity in {"None", "Unknown"}:
        rarity = None
    variants, prices = quotes(raw, fx)
    return {"id": f"{lang}:{raw['id']}", "tcgId": raw["id"], "setId": f"{lang}:{set_id}",
            "name": raw["name"], "language": lang, "number": raw["localId"], "rarity": rarity,
            "rarityRank": rank(rarity), "illustrator": raw.get("illustrator"), "types": raw.get("types") or [],
            "dexIds": raw.get("dexId") or [], "image": f"{raw['image']}/high.webp" if raw.get("image") else None,
            "imageLanguage": lang if raw.get("image") else None,
            "variants": variants, "prices": prices}


def collect(reader: SourceReader, scope: str, workers: int, rates: list[dict]) -> dict:
    fx = FxHistory(rates)
    sets: list[dict] = []
    cards: list[dict] = []
    def fetch_set(item: tuple[str, str]) -> tuple[str, dict]:
        lang, set_id = item
        return lang, reader.json(f"{API}/{lang}/sets/{quote(set_id, safe='')}")

    def fetch_card(item: tuple[str, str, dict]) -> dict:
        lang, set_id, brief = item
        raw = reader.json(f"{API}/{lang}/cards/{quote(brief['id'], safe='')}")
        return build_card(lang, set_id, raw, fx)

    with ThreadPoolExecutor(workers) as pool:
        ids = []
        for lang in SAMPLE:
            source = ([s["id"] for s in reader.json(f"{API}/{lang}/sets")]
                      if scope == "all" else SAMPLE[lang])
            ids.extend((lang, set_id) for set_id in source)
        details = []
        for lang, group in pool.map(fetch_set, ids):
            if group["serie"]["id"].casefold() in ("tcgp", "pocket"):
                continue
            sets.append(build_set(lang, group))
            for brief in group.get("cards", []):
                if scope != "featured" or brief["id"] in FEATURED[lang]:
                    details.append((lang, group["id"], brief))
                else:
                    cards.append(build_card(lang, group["id"], brief, fx))
        for index, card in enumerate(pool.map(fetch_card, details), 1):
            cards.append(card)
            if index % 250 == 0:
                print(f"{index}/{len(details)} fichas processadas", flush=True)
    return {"updatedAt": datetime.now(timezone.utc).isoformat(), "sets": sets, "cards": cards, "rates": rates}


def cache_featured_images(reader: SourceReader, catalog: dict, folder: Path, concurrency: int) -> None:
    def save(card: dict) -> None:
        if card["tcgId"] not in FEATURED[card["language"]] or not card["image"]:
            return
        body = reader.get(card["image"])
        if body[:4] != b"RIFF" or body[8:12] != b"WEBP":
            raise ValueError(f"Imagem inválida: {card['image']}")
        name = f"{card['language']}-{card['tcgId']}.webp"
        write_atomic(folder / name, body)
        card["image"] = f"/cards/{name}"
    with ThreadPoolExecutor(concurrency) as pool:
        list(pool.map(save, catalog["cards"]))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scope", choices=["featured", "sample", "all"], default="sample")
    parser.add_argument("--workers", type=int, default=int(os.getenv("TCGDEX_CONCURRENCY", "4")))
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--raw", type=Path, default=ROOT / ".cache" / "sources")
    parser.add_argument("--fx-start", type=date.fromisoformat)
    parser.add_argument("--fx-only", action="store_true", help="Exportar apenas as taxas (usar --output dedicado)")
    parser.add_argument("--images", type=Path, default=DEFAULT_OUTPUT.parents[1] / "cards",
                        help="Pasta pública para as imagens das cartas em destaque")
    args = parser.parse_args()
    if args.fx_only and args.output.resolve() == DEFAULT_OUTPUT.resolve():
        parser.error("--fx-only requer --output dedicado")
    if not 1 <= args.workers <= 16:
        parser.error("--workers requer valor entre 1 e 16")
    reader = SourceReader(args.raw)
    today = datetime.now(timezone.utc).date()
    rates = fx_rates(reader, args.fx_start or today - timedelta(days=40), today)
    payload = {"rates": rates} if args.fx_only else collect(reader, args.scope, args.workers, rates)
    if not args.fx_only:
        cache_featured_images(reader, payload, args.images, args.workers)
    write_atomic(args.output, json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode())
    print(f"{args.output}: {len(payload.get('sets', []))} coleções, {len(payload.get('cards', []))} cartas, {len(rates)} taxas.")


if __name__ == "__main__":
    main()
