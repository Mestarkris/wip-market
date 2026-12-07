"""Readings that settle questions, each taken from several independent public sources.

A reading counts only when at least two sources answer and every one of them sits within a small tolerance of
the median. If the sources disagree, the question is void and stakes go back: one broken or tampered feed can
never pick a winner on its own.

  crypto   Coinbase, Kraken and CoinGecko: the 1-minute candle at the deadline (CoinGecko's nearest 5-minute point)
  stocks   Yahoo Finance and Nasdaq: the official daily close
  fx       the European Central Bank reference rate, cross-checked against Frankfurter's copy of it
  weather  Open-Meteo, which blends the national weather services' models (one source: nobody can move the weather)
"""
import csv
import io
import logging
import statistics
import time
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

import httpx

from .config import OFFLINE

log = logging.getLogger("wip.oracle")
TOL = 0.005                  # sources must agree within 0.5% of the median
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) wip-market/0.2", "Accept": "application/json"}

# coin id -> (Coinbase product, Kraken pair)
VENUES = {"bitcoin": ("BTC-USD", "XBTUSD"), "ethereum": ("ETH-USD", "ETHUSD"), "solana": ("SOL-USD", "SOLUSD"),
          "ripple": ("XRP-USD", "XRPUSD"), "dogecoin": ("DOGE-USD", "XDGUSD")}


@dataclass
class Reading:
    value: float | None                       # the median, when the sources agree
    sources: dict[str, float] = field(default_factory=dict)
    urls: list[str] = field(default_factory=list)
    status: str = "ok"                        # ok | waiting (too few answers yet) | disagree
    note: str = ""

    def text(self, fmt) -> str:
        parts = ", ".join(f"{k} {fmt(v)}" for k, v in self.sources.items())
        return f"median {fmt(self.value)} ({parts})" if self.value is not None else parts


def consensus(vals: dict[str, float | None], urls: list[str], need: int = 2, tol: float = TOL) -> Reading:
    got = {k: v for k, v in vals.items() if v is not None and v > 0}
    if len(got) < need:
        return Reading(None, got, urls, "waiting", f"{len(got)} of {len(vals)} sources answered")
    med = statistics.median(got.values())
    worst = max(abs(v / med - 1) for v in got.values())
    if worst > tol:
        return Reading(None, got, urls, "disagree", f"sources differ by {worst:.2%}, more than the {tol:.1%} allowed")
    return Reading(med, got, urls)


def _get(url: str, accept: str = "application/json", **params):
    if OFFLINE:
        return None
    try:
        r = httpx.get(url, params=params or None, headers={**UA, "Accept": accept}, timeout=15, follow_redirects=True)
        r.raise_for_status()
        return r
    except httpx.HTTPError as exc:
        log.info("oracle fetch failed %s: %s", url, exc)
        return None


def _ts(t: datetime) -> int:
    return int(t.replace(tzinfo=UTC).timestamp())


# ---------- crypto ----------
_settled: dict[str, Reading] = {}          # a reading at a past moment never changes, so keep it


def _coinbase_at(product: str, t: int) -> float | None:
    start = datetime.fromtimestamp(t, UTC)
    r = _get(f"https://api.exchange.coinbase.com/products/{product}/candles", granularity=60,
             start=start.strftime("%Y-%m-%dT%H:%M:%SZ"), end=(start + timedelta(minutes=2)).strftime("%Y-%m-%dT%H:%M:%SZ"))
    try:
        rows = sorted(r.json()) if r else []          # [time, low, high, open, close, volume]
        row = next((x for x in rows if x[0] == t), None)
        return float(row[3]) if row else None
    except (ValueError, TypeError, IndexError):
        return None


def _kraken_at(pair: str, t: int) -> float | None:
    r = _get("https://api.kraken.com/0/public/OHLC", pair=pair, interval=1, since=t - 60)
    try:
        res = r.json()["result"] if r else {}
        rows = next(v for k, v in res.items() if k != "last")   # [time, open, high, low, close, vwap, volume, count]
        row = next((x for x in rows if int(x[0]) == t), None)
        return float(row[1]) if row else None
    except (ValueError, KeyError, StopIteration, TypeError):
        return None


def _gecko_at(coin_id: str, t: int) -> float | None:
    r = _get(f"https://api.coingecko.com/api/v3/coins/{coin_id}/market_chart/range", vs_currency="usd",
             **{"from": t - 600, "to": t + 600})
    try:
        pts = r.json()["prices"] if r else []
        best = min(pts, key=lambda p: abs(p[0] / 1000 - t)) if pts else None
        return float(best[1]) if best and abs(best[0] / 1000 - t) <= 450 else None
    except (ValueError, KeyError, TypeError):
        return None


def crypto_urls(coin_id: str) -> list[str]:
    cb, kr = VENUES.get(coin_id, ("", ""))
    return [f"https://exchange.coinbase.com/trade/{cb}", f"https://pro.kraken.com/app/trade/{kr.lower()}",
            f"https://www.coingecko.com/en/coins/{coin_id}"]


def crypto_at(coin_id: str, when: datetime) -> Reading:
    """The price at a past moment (a naive UTC datetime, whole minute), from three venues."""
    key = f"{coin_id}@{when:%Y%m%dT%H%M}"
    if key in _settled:
        return _settled[key]
    t = _ts(when.replace(second=0, microsecond=0))
    if time.time() < t + 90:
        return Reading(None, {}, crypto_urls(coin_id), "waiting", "the deadline minute has not closed yet")
    cb, kr = VENUES.get(coin_id, (None, None))
    vals = {"Coinbase": _coinbase_at(cb, t) if cb else None, "Kraken": _kraken_at(kr, t) if kr else None,
            "CoinGecko": _gecko_at(coin_id, t)}
    reading = consensus(vals, crypto_urls(coin_id))
    if reading.status == "ok" or time.time() > t + 3600:
        _settled[key] = reading
    return reading


_live: dict[str, tuple[float, Reading]] = {}


def crypto_now(coin_id: str, max_age: float = 15) -> tuple[Reading, float]:
    """Live price from three venues and its age in seconds. Odds that use it pause when it is stale."""
    hit = _live.get(coin_id)
    if hit and time.time() - hit[0] < max_age:
        return hit[1], time.time() - hit[0]
    cb, kr = VENUES.get(coin_id, (None, None))
    vals: dict[str, float | None] = {"Coinbase": None, "Kraken": None, "CoinGecko": None}
    r = _get(f"https://api.coinbase.com/v2/prices/{cb}/spot") if cb else None
    try:
        vals["Coinbase"] = float(r.json()["data"]["amount"]) if r else None
    except (ValueError, KeyError):
        pass
    r = _get("https://api.kraken.com/0/public/Ticker", pair=kr) if kr else None
    try:
        res = r.json()["result"] if r else {}
        vals["Kraken"] = float(next(iter(res.values()))["c"][0]) if res else None
    except (ValueError, KeyError, StopIteration):
        pass
    from .prices import spot_usd
    vals["CoinGecko"] = spot_usd(coin_id, max_age=60)
    reading = consensus(vals, crypto_urls(coin_id))
    if reading.status == "ok":
        _live[coin_id] = (time.time(), reading)
        return reading, 0.0
    if hit:
        return hit[1], time.time() - hit[0]
    return reading, 1e9


# ---------- order books: what it costs to push a price ----------
_depth: dict[str, tuple[float, float]] = {}


def push_cost(coin_id: str, move: float) -> float | None:
    """Dollars of buying needed to lift the price by `move` (e.g. 0.02) on Coinbase and on Kraken at once.
    The median of three venues only moves if at least two move, so this is a floor on the cost of cheating."""
    key = f"{coin_id}:{move:.4f}"
    hit = _depth.get(key)
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    cb, kr = VENUES.get(coin_id, (None, None))
    total, seen = 0.0, 0
    r = _get(f"https://api.exchange.coinbase.com/products/{cb}/book", level=2) if cb else None
    try:
        asks = [(float(p), float(s)) for p, s, _ in r.json()["asks"]] if r else []
        if asks:
            top = asks[0][0]
            total += sum(p * s for p, s in asks if p <= top * (1 + move))
            seen += 1
    except (ValueError, KeyError, TypeError):
        pass
    r = _get("https://api.kraken.com/0/public/Depth", pair=kr, count=500) if kr else None
    try:
        res = r.json()["result"] if r else {}
        asks = [(float(a[0]), float(a[1])) for a in next(iter(res.values()))["asks"]] if res else []
        if asks:
            top = asks[0][0]
            total += sum(p * s for p, s in asks if p <= top * (1 + move))
            seen += 1
    except (ValueError, KeyError, TypeError, StopIteration):
        pass
    if seen < 2:
        return None
    _depth[key] = (time.time(), total)
    return total


# ---------- stocks ----------
def _nasdaq_closes(ticker: str) -> dict[date, tuple[float, float]]:
    """date -> (close, volume) from Nasdaq's public quote history."""
    frm = (datetime.now(UTC) - timedelta(days=40)).strftime("%Y-%m-%d")
    r = _get(f"https://api.nasdaq.com/api/quote/{ticker}/historical", assetclass="stocks", fromdate=frm, limit=40)
    out = {}
    try:
        for row in (r.json()["data"]["tradesTable"]["rows"] if r else []):
            d = datetime.strptime(row["date"], "%m/%d/%Y").date()
            out[d] = (float(row["close"].replace("$", "").replace(",", "")), float(row["volume"].replace(",", "") or 0))
    except (ValueError, KeyError, TypeError):
        pass
    return out


def stock_urls(ticker: str) -> list[str]:
    return [f"https://finance.yahoo.com/quote/{ticker}/history", f"https://www.nasdaq.com/market-activity/stocks/{ticker.lower()}/historical"]


def stock_close(ticker: str, d: date) -> Reading:
    from .signals import closes
    nq = _nasdaq_closes(ticker).get(d)
    return consensus({"Yahoo": closes(ticker).get(d), "Nasdaq": nq[0] if nq else None}, stock_urls(ticker))


def dollar_volume(ticker: str) -> float | None:
    """Average daily dollars traded over the last 10 sessions."""
    rows = sorted(_nasdaq_closes(ticker).items())[-10:]
    if not rows:
        return None
    return sum(c * v for _, (c, v) in rows) / len(rows)


# ---------- exchange rates (ECB reference rates) ----------
def _ecb(cur: str, d: date) -> float | None:
    r = _get(f"https://data-api.ecb.europa.eu/service/data/EXR/D.{cur}.EUR.SP00.A", accept="text/csv", format="csvdata",
             startPeriod=d.isoformat(), endPeriod=d.isoformat())
    try:
        rows = list(csv.DictReader(io.StringIO(r.text))) if r else []
        return float(rows[0]["OBS_VALUE"]) if rows else None
    except (ValueError, KeyError, IndexError):
        return None


def _frankfurter(cur: str, d: date) -> float | None:
    r = _get(f"https://api.frankfurter.dev/v1/{d.isoformat()}", base="EUR", symbols=cur)
    try:
        body = r.json() if r else {}
        return float(body["rates"][cur]) if body.get("date") == d.isoformat() else None
    except (ValueError, KeyError):
        return None


def fx_urls(cur: str) -> list[str]:
    return [f"https://data.ecb.europa.eu/data/datasets/EXR/EXR.D.{cur}.EUR.SP00.A", f"https://api.frankfurter.dev/v1/latest?base=EUR&symbols={cur}"]


def fx_rate(cur: str, d: date) -> Reading:
    """Units of `cur` per euro on day d, as fixed by the European Central Bank."""
    return consensus({"ECB": _ecb(cur, d), "Frankfurter": _frankfurter(cur, d)}, fx_urls(cur), tol=0.0005)


def fx_latest(cur: str) -> tuple[date, float] | None:
    r = _get("https://api.frankfurter.dev/v1/latest", base="EUR", symbols=cur)
    try:
        body = r.json() if r else {}
        return date.fromisoformat(body["date"]), float(body["rates"][cur])
    except (ValueError, KeyError):
        return None


# ---------- weather ----------
def weather_url(lat: float, lon: float) -> str:
    return f"https://open-meteo.com/en/docs#latitude={lat}&longitude={lon}"


def forecast_high(lat: float, lon: float, d: date) -> float | None:
    r = _get("https://api.open-meteo.com/v1/forecast", latitude=lat, longitude=lon, daily="temperature_2m_max",
             timezone="UTC", start_date=d.isoformat(), end_date=d.isoformat())
    try:
        return float(r.json()["daily"]["temperature_2m_max"][0]) if r else None
    except (ValueError, KeyError, IndexError, TypeError):
        return None


def observed_high(lat: float, lon: float, d: date) -> Reading:
    """The day's highest temperature (UTC day), read once the day is over."""
    if datetime.now(UTC).date() <= d:
        return Reading(None, {}, [weather_url(lat, lon)], "waiting", "the day is not over")
    v = forecast_high(lat, lon, d)           # for a past day this is the models' analysis of what happened
    return consensus({"Open-Meteo": v}, [weather_url(lat, lon)], need=1)


# ---------- sports: a second scoreboard ----------
def _team_words(name: str) -> set[str]:
    stop = {"fc", "afc", "cf", "sc", "the", "united", "city", "club", "de", "real"}
    words = {w for w in "".join(c if c.isalnum() else " " for c in name.lower()).split() if len(w) > 2}
    return (words - stop) or words


def sportsdb_score(day: date, home: str, away: str) -> tuple[int, int] | None:
    """The final score from TheSportsDB (free key), matched by team names; None if it has no such game."""
    r = _get("https://www.thesportsdb.com/api/v1/json/123/eventsday.php", d=day.isoformat(), s="Soccer")
    try:
        events = (r.json().get("events") or []) if r else []
    except ValueError:
        return None
    hw, aw = _team_words(home), _team_words(away)
    for e in events:
        if (_team_words(e.get("strHomeTeam") or "") & hw) and (_team_words(e.get("strAwayTeam") or "") & aw):
            if e.get("intHomeScore") in (None, "") or e.get("intAwayScore") in (None, ""):
                return None
            return int(e["intHomeScore"]), int(e["intAwayScore"])
    return None
