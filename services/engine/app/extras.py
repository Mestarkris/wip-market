"""Casino-floor features on top of house questions, all settled from the same public data:

  daily     one featured question a day; its favourite option pays boosted odds, and every wallet gets one free pick
  cashout   sell an open bet back to the house before its events start, at today's odds less the edge
  flash     BTC, ETH and SOL up or down over the next 15 minutes, settled from the Coinbase, Kraken and CoinGecko median
"""
import logging
import math
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import prices
from .config import COMBO_EDGE
from .db import Combo, DailyFeature, FreePick, Market, Story, utcnow
from .rules import short_name

log = logging.getLogger("wip.extras")
BOOST = 1.25
POINTS_PER_WIN = 10


class ExtraError(ValueError):
    pass


def today(now: datetime | None = None) -> str:
    return (now or utcnow()).strftime("%Y-%m-%d")


# ---------- daily question, boost and free pick ----------
def _good_feature(m: Market | None, now: datetime) -> bool:
    return bool(m and m.status == "live" and m.close_time > now + timedelta(minutes=10))


def feature(db: Session, now: datetime | None = None) -> DailyFeature | None:
    """Today's featured option, picked once a day: the favourite of a house question closing in 1 to 36 hours.

    Matches come first, then whatever closes soonest, so the result lands while people still care."""
    now = now or utcnow()
    day = today(now)
    row = db.get(DailyFeature, day)
    if row and _good_feature(row.market, now):
        return row
    if row and db.scalar(select(func.count()).select_from(FreePick).where(FreePick.day == day)):
        return row          # people already picked on it; keep it even after it closes
    cands = db.scalars(select(Market).where(Market.origin == "house", Market.status == "live",
                                            Market.group_title.is_not(None), Market.template != "FLASH",
                                            Market.close_time > now + timedelta(hours=1),
                                            Market.close_time < now + timedelta(hours=36))).all()
    groups: dict[tuple[int, str], list[Market]] = {}
    from .integrity import is_free_play
    for m in cands:
        if is_free_play(m):
            continue                     # the boost is real money, so it never lands on a free-play question
        groups.setdefault((m.story_id, m.group_title or ""), []).append(m)
    best = None
    for opts in groups.values():
        if len(opts) < 2:
            continue
        fav = max(opts, key=lambda m: (m.last_yes_price or m.initial_probability))
        p = fav.last_yes_price or fav.initial_probability
        if not 0.25 <= p <= 0.7:
            continue
        key = (fav.template != "MATCH", fav.close_time, fav.id)
        if best is None or key < best[0]:
            best = (key, fav)
    if not best:
        return row
    if row:
        row.market_id, row.market = best[1].id, best[1]
    else:
        row = DailyFeature(day=day, market_id=best[1].id, boost=BOOST)
        db.add(row)
    db.commit()
    return row


def boost_for(db: Session, market_id: int, side: str) -> float:
    if side != "yes":
        return 1.0
    row = db.get(DailyFeature, today())
    return row.boost if row and row.market_id == market_id else 1.0


def group_of(db: Session, m: Market) -> list[Market]:
    return db.scalars(select(Market).where(Market.story_id == m.story_id, Market.group_title == m.group_title)
                      .order_by(Market.id)).all()


def _price(m: Market) -> float:
    from .combos import side_price
    return side_price(m, "yes")


def daily_out(db: Session, row: DailyFeature | None) -> dict | None:
    if not row:
        return None
    m = row.market
    opts = group_of(db, m)
    s = m.story
    return {"day": row.day, "boost": row.boost, "boosted_market_id": m.id, "group_title": m.group_title,
            "close_time": m.close_time.isoformat() + "Z", "rules_text": m.rules_text, "status": m.status,
            "story": {"id": s.id, "title": s.title, "category": s.category, "image_url": s.image_url},
            "options": [{"market_id": o.id, "label": o.option_label, "price": _price(o),
                         "odds": round(1 / _price(o) * (row.boost if o.id == m.id else 1), 2),
                         "base_odds": round(1 / _price(o), 2), "status": o.status,
                         "result": _pick_result(o)} for o in opts]}


def _pick_result(m: Market) -> str:
    if m.status == "voided":
        return "void"
    r = m.resolution
    if r and r.final:
        return "won" if r.outcome == "yes" else "lost"
    return "pending"


def pick_message(day: str, market_id: int) -> str:
    return f"WIP MARKET free pick {day} #{market_id}"


def free_pick(db: Session, wallet: str, market_id: int, signature: str) -> FreePick:
    from .sigcheck import wallet_signed
    row = feature(db)
    if not row:
        raise ExtraError("There is no question of the day yet. Check back soon")
    m = db.get(Market, market_id)
    if not m or m.story_id != row.market.story_id or m.group_title != row.market.group_title:
        raise ExtraError("That option is not on today's question")
    if m.status != "live" or m.close_time <= utcnow():
        raise ExtraError("Today's question has closed")
    if not wallet_signed(wallet, pick_message(row.day, market_id), signature):
        raise ExtraError("The wallet signature does not match")
    if db.scalar(select(FreePick.id).where(FreePick.wallet == wallet, FreePick.day == row.day)):
        raise ExtraError("You already made today's free pick")
    if not wallet_is_real(wallet):
        raise ExtraError("Free picks need a wallet that has made at least one transaction on Solana devnet")
    fp = FreePick(wallet=wallet, day=row.day, market_id=market_id)
    db.add(fp)
    db.commit()
    return fp


_real: dict[str, bool] = {}


def wallet_is_real(wallet: str) -> bool:
    """A wallet must have made at least one devnet transaction to take free picks, so a thousand fresh keys
    made by a script earn nothing. Cached once true."""
    from .config import OFFLINE
    if _real.get(wallet) or OFFLINE:
        return True
    from .combos import _rpc
    try:
        sigs = _rpc("getSignaturesForAddress", [wallet, {"limit": 1}]) or []
    except Exception as exc:  # noqa: BLE001 - an RPC hiccup must not lock everyone out
        log.info("wallet history check failed: %s", exc)
        return True
    _real[wallet] = bool(sigs)
    return _real[wallet]


def play_message(market_id: int) -> str:
    return f"WIP MARKET free play #{market_id}"


def free_play(db: Session, wallet: str, market_id: int, signature: str) -> FreePick:
    """A points-only pick on a free-play question (Wikipedia readers): one per wallet per question."""
    from .integrity import is_free_play
    from .sigcheck import wallet_signed
    m = db.get(Market, market_id)
    if not m or not is_free_play(m):
        raise ExtraError("That question takes real bets, not free picks")
    if m.status != "live" or m.close_time <= utcnow():
        raise ExtraError("This question has closed")
    if not wallet_signed(wallet, play_message(market_id), signature):
        raise ExtraError("The wallet signature does not match")
    if not wallet_is_real(wallet):
        raise ExtraError("Free picks need a wallet that has made at least one transaction on Solana devnet")
    key = f"q{group_of(db, m)[0].id}"[:10]
    if db.scalar(select(FreePick.id).where(FreePick.wallet == wallet, FreePick.day == key)):
        raise ExtraError("You already made a free pick on this question")
    fp = FreePick(wallet=wallet, day=key, market_id=market_id)
    db.add(fp)
    db.commit()
    return fp


def player_stats(picks: list[FreePick]) -> dict:
    """Points and streak: 10 points per correct pick; the streak counts correct picks back from the latest settled one."""
    picks = sorted(picks, key=lambda f: f.created_at, reverse=True)
    results = [(f, _pick_result(f.market)) for f in picks]
    won = sum(1 for _, r in results if r == "won")
    lost = sum(1 for _, r in results if r == "lost")
    streak = 0
    for _, r in results:
        if r == "pending" or r == "void":
            continue
        if r != "won":
            break
        streak += 1
    return {"points": won * POINTS_PER_WIN, "won": won, "lost": lost, "streak": streak,
            "history": [{"day": f.day, "market_id": f.market_id, "label": f.market.option_label,
                         "question": f.market.group_title, "result": r} for f, r in results[:14]]}


def players(db: Session, limit: int = 20) -> list[dict]:
    from .combos import short_wallet
    by: dict[str, list[FreePick]] = {}
    for f in db.scalars(select(FreePick)).all():
        by.setdefault(f.wallet, []).append(f)
    rows = []
    for w, picks in by.items():
        st = player_stats(picks)
        rows.append({"wallet": short_wallet(w), "points": st["points"], "won": st["won"], "lost": st["lost"],
                     "streak": st["streak"]})
    rows.sort(key=lambda r: (-r["points"], -r["streak"], r["lost"]))
    return rows[:limit]


# ---------- cash out ----------
CASHOUT_EDGE = COMBO_EDGE


def cashout_value(c: Combo, now: datetime | None = None) -> tuple[float | None, str]:
    """What the house pays now to close this bet: the payout it would owe if every remaining pick won,
    times today's chance of that, less the edge. None (with the reason) when it can't be sold."""
    from .combos import _leg_result, combined_odds, side_price
    now = now or utcnow()
    if c.status != "open":
        return None, "Only open bets can be cashed out"
    chance, live_odds, any_void = 1.0, [], False
    for leg in c.legs:
        r = _leg_result(leg)
        if r == "lost":
            return None, "A pick on this bet has lost"
        if r == "void":
            any_void = True
            continue
        live_odds.append(leg.odds)
        if r == "won":
            continue
        m = leg.market
        if m.status != "live" or m.close_time <= now + timedelta(minutes=1):
            return None, "Cash out closes when a pick's event starts"
        chance *= side_price(m, leg.side)
    if chance == 1.0:
        return None, "Every pick is settled; the bet pays out on its own"
    full = c.potential_payout if not any_void else min(c.potential_payout, c.stake * combined_odds(live_odds))
    value = math.floor(full * chance * (1 - CASHOUT_EDGE) * 100) / 100
    if value < 0.5:
        return None, "The cash out value is under $0.50"
    return value, ""


def cashout_message(combo_id: int, value: float) -> str:
    return f"WIP MARKET cash out bet #{combo_id} for ${value:.2f}"


def cash_out(db: Session, c: Combo, value: float, signature: str) -> Combo:
    from .sigcheck import wallet_signed
    if not wallet_signed(c.wallet, cashout_message(c.id, value), signature):
        raise ExtraError("The wallet signature does not match this bet")
    now_value, why = cashout_value(c)
    if now_value is None:
        raise ExtraError(why)
    if abs(now_value - value) > max(0.02, value * 0.02):
        raise ExtraError(f"The cash out value moved to ${now_value:.2f}. Try again")
    c.status, c.result, c.payout, c.settled_at = "settled", "cashout", round(value, 2), utcnow()
    db.commit()
    return c


# ---------- flash markets ----------
FLASH_COINS = [("bitcoin", "BTC"), ("ethereum", "ETH"), ("solana", "SOL")]
FLASH_MINUTES = 15
FLASH_TITLE = "Crypto flash: up or down in 15 minutes"


def flash_story(db: Session) -> Story:
    s = db.scalar(select(Story).where(Story.status == "flash"))
    if not s:
        s = Story(title=FLASH_TITLE, category="crypto", stage="CONFIRMED", status="flash")
        db.add(s)
        db.flush()
    return s


def _next_slot(now: datetime) -> datetime:
    base = now.replace(second=0, microsecond=0)
    return base + timedelta(minutes=FLASH_MINUTES - base.minute % FLASH_MINUTES)


def _fmt(x: float) -> str:
    return f"${x:,.2f}" if x < 1000 else f"${x:,.0f}"


def ensure_flash(db: Session, now: datetime | None = None) -> int:
    """Keep one open up/down question per coin for the next quarter hour, plus the one after when the next is
    about to close. The strike is the spot price when the question opens."""
    now = now or utcnow()
    slot = _next_slot(now)
    slots = [slot] + ([slot + timedelta(minutes=FLASH_MINUTES)] if slot - now < timedelta(minutes=4) else [])
    story = None
    made = 0
    for close in slots:
        for coin_id, ticker in FLASH_COINS:
            key = f"flash:{coin_id}:{close:%Y%m%dT%H%M}"
            if db.scalar(select(Market.id).where(Market.resolution_source.like(key + ":%"))):
                continue
            from . import integrity, oracle
            reading, age = oracle.crypto_now(coin_id)
            if reading.value is None or age > integrity.STALE_SECS:
                continue
            spot = reading.value
            story = story or flash_story(db)
            title = f"{ticker} at {close:%H:%M} UTC: higher or lower than {_fmt(spot)}?"
            rules = (f"Settled from the {ticker}/USD price at {close:%H:%M} UTC: the median of Coinbase and Kraken (the "
                     "1-minute candle that opens at the deadline) and CoinGecko (its nearest 5-minute point), which must agree "
                     f"within 0.5% or the round is void. The start price {_fmt(spot)} is the same median when the round opened. "
                     "Exactly the start price is a push and stakes are returned. Odds follow the live price; betting closes "
                     "2 minutes before the deadline.")
            ms = []
            for label, side in (("Higher", "up"), ("Lower", "down")):
                q = f"{title} ({label})"
                ms.append(Market(story_id=story.id, template="FLASH", question=q[:300], short_name=short_name(q),
                                 rules_text=rules, resolution_source=f"{key}:{spot:.8f}:{side}", close_time=close,
                                 initial_probability=0.5, probability_method="house_line", status="live", origin="house",
                                 prompt_version="flash@v2", group_title=title[:300], option_label=label))
            if not integrity.stamp(ms):
                log.info("flash %s skipped: too cheap to cheat (%s)", ticker, ms[0].cheat_label)
                continue
            db.add_all(ms)
            made += 1
    if made:
        db.commit()
    return made


def flash_outcome(m: Market):
    """('yes'|'no', why, evidence), None while waiting, or 'void' on a push or missing data."""
    from . import oracle
    _, coin_id, _, strike, side = m.resolution_source.split(":")
    if m.prompt_version == "flash@v1":           # rounds opened before multi-source settlement keep their own rule
        spot = prices.spot_after(coin_id, m.close_time)
        if spot is None:
            return "void" if utcnow() - m.close_time > timedelta(hours=2) else None
        why, urls = f"CoinGecko spot was {_fmt(spot)} after the deadline", [prices.source_url(coin_id)]
    else:
        r = oracle.crypto_at(coin_id, m.close_time)
        if r.status == "disagree":
            return "void"
        if r.value is None:
            return "void" if utcnow() - m.close_time > timedelta(hours=2) else None
        spot, why, urls = r.value, f"Price at {m.close_time:%H:%M} UTC: {r.text(_fmt)}", r.urls
    k = float(strike)
    if spot == k:
        return "void"
    up = spot > k
    return ("yes" if up == (side == "up") else "no", f"{why}, against {_fmt(k)} at the start.", urls)


def flash_open(db: Session) -> list[Market]:
    now = utcnow()
    return db.scalars(select(Market).where(Market.template == "FLASH", Market.status == "live",
                                           Market.close_time > now).order_by(Market.close_time, Market.id)).all()


def flash_recent(db: Session, limit: int = 12) -> list[Market]:
    return db.scalars(select(Market).where(Market.template == "FLASH", Market.option_label == "Higher",
                                           Market.status.in_(["proposed", "final", "voided"]))
                      .order_by(Market.close_time.desc()).limit(limit)).all()
