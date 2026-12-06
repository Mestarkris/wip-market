"""Free spot prices from CoinGecko's public API (no key) for PRICE_THRESHOLD markets.

A price market stores its machine-readable rule in resolution_source, e.g.
"CoinGecko bitcoin/USD spot (bitcoin >= 120000)", so the resolver needs no model to settle it.
"""
import logging
import math
import re
import time

import httpx

from .config import OFFLINE

log = logging.getLogger("wip.prices")

# words in a story -> CoinGecko coin id and display ticker
COINS = {
    "bitcoin": ("bitcoin", "BTC"), "btc": ("bitcoin", "BTC"),
    "ether": ("ethereum", "ETH"), "ethereum": ("ethereum", "ETH"), "eth": ("ethereum", "ETH"),
    "solana": ("solana", "SOL"), "sol": ("solana", "SOL"),
    "xrp": ("ripple", "XRP"), "dogecoin": ("dogecoin", "DOGE"), "doge": ("dogecoin", "DOGE"),
}
_SPEC_RE = re.compile(r"\(([a-z0-9-]+) (>=|<=) ([\d.]+)\)")


def detect_coin(text: str) -> tuple[str, str] | None:
    for word in re.findall(r"[a-z]+", text.lower()):
        if word in COINS:
            return COINS[word]
    return None


_cache: dict[str, tuple[float, float]] = {}   # coin -> (fetched_at, price); the free API allows ~5-30 calls/min


def spot_usd(coin_id: str, max_age: float = 120) -> float | None:
    if OFFLINE:
        return None
    hit = _cache.get(coin_id)
    if hit and time.time() - hit[0] < max_age:
        return hit[1]
    try:
        r = httpx.get("https://api.coingecko.com/api/v3/simple/price",
                      params={"ids": coin_id, "vs_currencies": "usd"}, timeout=15,
                      headers={"User-Agent": "wip-market/0.1"})
        r.raise_for_status()
        price = float(r.json()[coin_id]["usd"])
        _cache[coin_id] = (time.time(), price)
        return price
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        log.warning("price lookup failed for %s: %s", coin_id, exc)
        return None


def spot_after(coin_id: str, t) -> float | None:
    """Spot price fetched at or after t (a naive UTC datetime), so a cached price from before a deadline never settles it."""
    from datetime import timezone
    ts = t.replace(tzinfo=timezone.utc).timestamp()
    if time.time() < ts:
        return None
    hit = _cache.get(coin_id)
    if hit and hit[0] >= ts:
        return hit[1]
    return spot_usd(coin_id, max_age=0)


def nice_threshold(price: float, move: float = 0.05) -> float:
    """A round number about `move` above the current price (e.g. 97,312 -> 102,000)."""
    target = price * (1 + move)
    step = 10 ** max(0, math.floor(math.log10(target)) - 2)   # 3 significant digits: 102,177 -> 103,000
    if target < 10:
        step = 0.1 if target >= 1 else 0.01
    return round(math.ceil(target / step) * step, 2)


def spec(coin_id: str, op: str, threshold: float) -> str:
    return f"CoinGecko {coin_id}/USD spot ({coin_id} {op} {threshold:g})"


def parse_spec(resolution_source: str) -> tuple[str, str, float] | None:
    m = _SPEC_RE.search(resolution_source or "")
    return (m.group(1), m.group(2), float(m.group(3))) if m else None


def source_url(coin_id: str) -> str:
    return f"https://www.coingecko.com/en/coins/{coin_id}"
