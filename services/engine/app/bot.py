"""Post each new house question to a Telegram channel, with a link that opens it ready to bet.

Runs inside the engine worker when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. Flash questions are
skipped (one every few minutes would drown the channel); the daily question is posted once with its boost.
"""
import html
import logging
from datetime import timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import OFFLINE, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, WEB_URL
from .db import BotPost, Market, utcnow

log = logging.getLogger("wip.bot")
PER_CYCLE = 3


def enabled() -> bool:
    return bool(TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID) and not OFFLINE


def _send(text: str) -> bool:
    r = httpx.post(f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage", timeout=15,
                   json={"chat_id": TELEGRAM_CHAT_ID, "text": text, "parse_mode": "HTML", "disable_web_page_preview": False})
    if r.status_code != 200:
        log.warning("telegram send failed: %s %s", r.status_code, r.text[:200])
    return r.status_code == 200


def _odds(m: Market) -> str:
    from .combos import side_price
    return f"{1 / side_price(m, 'yes'):.2f}"


def message_for(opts: list[Market], boost: float = 1.0, boosted_id: int | None = None) -> str:
    m = opts[0]
    s = m.story
    lines = []
    if boosted_id:
        lines.append("<b>Question of the day, boosted odds</b>")
    lines += [f"<b>{html.escape(s.title)}</b>", "", html.escape(m.group_title or m.question)]
    for o in opts:
        odds = _odds(o)
        if o.id == boosted_id:
            odds = f"<s>{odds}</s> {float(odds) * boost:.2f}"
        lines.append(f"• {html.escape(o.option_label or o.question)}  <b>{odds}</b>")
    lines += ["", f"Closes {m.close_time:%a %-d %b %H:%M} UTC. Settled from public data.",
              f'<a href="{WEB_URL}/story/{s.id}">Bet on it (devnet, test USDC)</a>']
    return "\n".join(lines)


def run(db: Session) -> int:
    if not enabled():
        return 0
    from .extras import feature, group_of
    sent = 0
    row = feature(db)
    if row:
        key = f"daily:{row.day}"
        if not db.get(BotPost, key) and _send(message_for(group_of(db, row.market), row.boost, row.market_id)):
            db.add(BotPost(key=key))
            db.commit()
            sent += 1
    since = utcnow() - timedelta(hours=2)
    fresh = db.scalars(select(Market).where(Market.origin == "house", Market.status == "live", Market.template != "FLASH",
                                            Market.group_title.is_not(None), Market.created_at >= since)
                       .order_by(Market.created_at)).all()
    seen: set[str] = set()
    for m in fresh:
        key = f"q:{m.story_id}:{m.group_title}"[:400]
        if key in seen or db.get(BotPost, key):
            continue
        seen.add(key)
        if sent >= PER_CYCLE:
            break
        opts = [o for o in fresh if o.story_id == m.story_id and o.group_title == m.group_title]
        if _send(message_for(opts)):
            db.add(BotPost(key=key))
            db.commit()
            sent += 1
    return sent
