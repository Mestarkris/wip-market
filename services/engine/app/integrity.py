"""What it would cost to cheat a question, the sealed recipe that settles it, and live odds that move with the price.

Cost to cheat. Every question is settled by a public number. Before a question opens we estimate the cheapest way
to move that number, and real money is only taken when that costs at least CHEAT_MULTIPLE times the most a
bettor could win. Wikipedia reader counts fail the test (a script can add page views), so those questions are
free play: points on the leaderboard, never money.

Sealed recipe. A question's rules, sources and deadline are written as canonical JSON and hashed (SHA-256) when it
opens; the keeper writes that hash to Solana in a memo. Anyone can hash the recipe again and compare it with the
chain, so nobody (the house included) can change how a question settles once it is open.

Live odds. Crypto prices move every second, so a fixed line lets a fast bettor bet on a move that already
happened. Crypto questions are priced from the live three-venue price, and betting pauses when that price is stale.
"""
import hashlib
import json
import math
from datetime import datetime

from . import oracle
from .config import COMBO_MAX_PAYOUT
from .db import Market, utcnow

CHEAT_MULTIPLE = 1000
STALE_SECS = 30
FREE_PLAY_KINDS = ("wiki", "wikirace")
VOL = {"bitcoin": 0.55, "ethereum": 0.7, "solana": 0.9, "ripple": 0.9, "dogecoin": 1.0}   # yearly volatility
YEAR_SECS = 365 * 24 * 3600


def kind_of(m: Market) -> str:
    return (m.resolution_source or "").partition(":")[0]


def is_free_play(m: Market) -> bool:
    return kind_of(m) in FREE_PLAY_KINDS


def threshold() -> float:
    return CHEAT_MULTIPLE * COMBO_MAX_PAYOUT


def _fmt_usd(x: float) -> str:
    for unit, n in (("T", 1e12), ("B", 1e9), ("M", 1e6), ("k", 1e3)):
        if x >= n:
            return f"${x / n:.1f}{unit}".replace(".0", "")
    return f"${x:,.0f}"


# ---------- cost to cheat ----------
def _band(m: Market) -> float:
    """How far the settling number must move to change the answer, as a fraction of its level at the open."""
    if kind_of(m) == "flash":
        coin = m.resolution_source.split(":")[1]
        return max(0.001, VOL.get(coin, 0.8) * math.sqrt(15 * 60 / YEAR_SECS))   # a typical quarter-hour move
    rng = (m.resolution_source or "").rsplit(":", 1)[-1]
    try:
        lo, hi = (float(x) for x in rng.split("-"))
        mid = (lo + hi) / 2 if hi < 1e11 and lo > 0 else (lo or hi)
        width = (hi - lo) / 2 if hi < 1e11 and lo > 0 else mid * 0.02
        return max(0.005, width / mid)
    except ValueError:
        return 0.02


def assess(m: Market) -> dict:
    """{'usd': float|None, 'label': str, 'ok': bool, 'free_play': bool} for one option of a question."""
    k = kind_of(m)
    if k in FREE_PLAY_KINDS:
        return {"usd": 0.0, "label": "about $0: a script can add page views", "ok": False, "free_play": True}
    if k in ("game", "goals"):
        return {"usd": None, "label": "fix a professional game", "ok": True, "free_play": False}
    if k == "weather":
        return {"usd": None, "label": "change the weather", "ok": True, "free_play": False}
    if k == "fx":
        return {"usd": None, "label": "move the euro across the world currency market before the ECB fix", "ok": True,
                "free_play": False}
    if k in ("coin", "flash"):
        coin = m.resolution_source.split(":")[1]
        move = _band(m)
        cost = oracle.push_cost(coin, move)
        if cost is None:
            return {"usd": None, "label": "not measured (order books unavailable)", "ok": False, "free_play": False}
        return {"usd": cost, "label": f"{_fmt_usd(cost)} of buying to push the price {move:.2%} on two exchanges at once",
                "ok": cost >= threshold(), "free_play": False}
    if k == "stock":
        ticker = m.resolution_source.split(":")[1]
        dv = oracle.dollar_volume(ticker)
        if not dv:
            return {"usd": None, "label": "not measured (no trading volume)", "ok": False, "free_play": False}
        move = _band(m)
        cost = dv * move * 0.1           # roughly a tenth of a day's trading pushing one way to move the close that far
        return {"usd": cost, "label": f"{_fmt_usd(cost)} of one-way trading to move the close {move:.1%}",
                "ok": cost >= threshold(), "free_play": False}
    return {"usd": None, "label": "not measured", "ok": False, "free_play": False}


def stamp(ms: list[Market]) -> bool:
    """Fill a new question's cost to cheat and its sealed recipe. False if it is too cheap to cheat for money."""
    if not ms:
        return False
    a = assess(ms[0])
    for m in ms:
        m.cheat_usd, m.cheat_label = a["usd"], a["label"]
    h = recipe_hash(ms)
    for m in ms:
        m.recipe_hash = h
    return a["ok"] or a["free_play"]


# ---------- sealed recipe ----------
def _iso(dt: datetime) -> str:
    return dt.replace(microsecond=0).isoformat() + "Z"


def recipe(ms: list[Market]) -> str:
    """Canonical JSON for a question: sorted keys, no spaces. Hash exactly this string to check the seal."""
    first = ms[0]
    body = {"v": 1, "question": first.group_title or first.question, "closes": _iso(first.close_time),
            "rules": first.rules_text,
            "options": [{"label": m.option_label or m.question, "settles": m.resolution_source}
                        for m in sorted(ms, key=lambda x: x.resolution_source or "")]}
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def recipe_hash(ms: list[Market]) -> str:
    return hashlib.sha256(recipe(ms).encode("utf-8")).hexdigest()


def seal_memo(entries: list[tuple[int, str]]) -> str:
    return "wip-seal:v1 " + ";".join(f"#{mid}={h}" for mid, h in entries)


# ---------- live odds for crypto ----------
def _phi(x: float) -> float:
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


class Stale(Exception):
    pass


def live_yes(m: Market, now: datetime | None = None) -> float | None:
    """Chance the option wins from the live price, for crypto questions; None for other kinds.
    Raises Stale when the live price is too old to price a bet."""
    k = kind_of(m)
    if k not in ("coin", "flash"):
        return None
    now = now or utcnow()
    parts = m.resolution_source.split(":")
    coin = parts[1]
    reading, age = oracle.crypto_now(coin)
    if reading.value is None or age > STALE_SECS:
        raise Stale("Crypto prices are refreshing. Try again in a few seconds")
    s = reading.value
    tau = max(60.0, (m.close_time - now).total_seconds()) / YEAR_SECS
    sd = VOL.get(coin, 0.8) * math.sqrt(tau)
    if k == "flash":
        strike, side = float(parts[3]), parts[4]
        up = _phi(math.log(s / strike) / sd)
        return up if side == "up" else 1 - up
    lo, hi = (float(x) for x in parts[2].split("-"))
    p_hi = _phi(math.log(min(hi, 1e11) / s) / sd) if hi < 1e11 else 1.0
    p_lo = _phi(math.log(lo / s) / sd) if lo > 0 else 0.0
    return max(0.0, p_hi - p_lo)


# ---------- upkeep, from the worker loop ----------
def backfill(db, limit: int = 20) -> int:
    """Stamp open questions created before integrity checks existed (cost to cheat and recipe hash)."""
    from sqlalchemy import select
    ms = db.scalars(select(Market).where(Market.origin == "house", Market.status == "live", Market.recipe_hash == "")
                    .order_by(Market.id).limit(300)).all()
    groups: dict[tuple, list[Market]] = {}
    for m in ms:
        groups.setdefault((m.story_id, m.group_title or m.id), []).append(m)
    done = 0
    for g in list(groups.values())[:limit]:
        stamp(g)
        done += 1
    if done:
        db.commit()
    return done


def refresh_live(db) -> int:
    """Move open crypto questions' shown odds to the live price, so the feed matches what a bet would get."""
    from sqlalchemy import or_, select
    now = utcnow()
    ms = db.scalars(select(Market).where(Market.origin == "house", Market.status == "live", Market.close_time > now,
                                         or_(Market.resolution_source.like("coin:%"), Market.resolution_source.like("flash:%")))).all()
    n = 0
    for m in ms:
        try:
            p = live_yes(m, now)
        except Stale:
            continue
        if p is not None:
            m.last_yes_price = round(min(0.99, max(0.01, p)), 4)
            n += 1
    if n:
        db.commit()
    return n
