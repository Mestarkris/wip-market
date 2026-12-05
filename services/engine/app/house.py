"""House questions: odds on every fresh story, backed by the house wallet and settled from our own news data.

On-chain pm-AMM markets cost SOL to open, so only a few can exist at once. House questions cost nothing to open:
the house quotes fixed odds, takes the stake in test USDC (same flow as combos) and pays winners automatically.
They settle from the outlets we already track, so no model or admin is needed:

  * "Will N+ outlets be covering this by <24h>?"            yes/no
  * "How many outlets will cover this by <3 days>?"          three options, exactly one wins
"""
import logging
import re
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .db import Market, Story, StoryEvent, utcnow
from .rules import short_name

log = logging.getLogger("wip.house")
ORIGIN = "house"
FRESH_HOURS = 36          # stories touched this recently get house questions
MAX_STORIES = 60          # at most this many stories with open house questions at once
PER_CYCLE = 25
_SPEC = re.compile(r"^outlets:(\d+)-(\d+)$")   # inclusive range; 999 means "or more"


def is_house(m: Market) -> bool:
    return m.origin == ORIGIN


def _short(title: str, n: int = 70) -> str:
    t = title.strip().rstrip(".")
    return t if len(t) <= n else t[: n - 1].rsplit(" ", 1)[0] + "…"


def outlets_by(story: Story, at: datetime) -> int:
    return len({a.outlet for a in story.articles if a.published_at <= at})


def _freshness(story: Story, now: datetime) -> str:
    last = max((a.published_at for a in story.articles), default=story.updated_at)
    h = (now - last).total_seconds() / 3600
    return "hot" if h < 6 else "warm" if h < 24 else "cold"


# chance that the story gains at least one more outlet in 24h, and the 3-day spread over (none-ish, some, lots)
_P_MORE = {"hot": 0.55, "warm": 0.35, "cold": 0.15}
_SPREAD = {"hot": (0.40, 0.37, 0.23), "warm": (0.58, 0.30, 0.12), "cold": (0.80, 0.15, 0.05)}


def _rules(story_title: str) -> str:
    return ("Counts the distinct news outlets in WIP MARKET's tracked feeds that carry an article on this story "
            f"(“{_short(story_title, 120)}”) published before the deadline. Settled automatically from the feed "
            "data shown on the story page.")


def open_for(story: Story, now: datetime | None = None) -> list[Market]:
    now = now or utcnow()
    n = len({a.outlet for a in story.articles})
    fresh = _freshness(story, now)
    title = _short(story.title)
    created: list[Market] = []

    d1 = (now + timedelta(hours=24)).replace(minute=0, second=0, microsecond=0)
    need = n + 1
    q = f"Will {need}+ outlets be covering “{title}” by {d1:%a %H:%M} UTC?"
    created.append(Market(story_id=story.id, template="COVERAGE", question=q, short_name=short_name(q),
                          rules_text=_rules(story.title), resolution_source=f"outlets:{need}-999", close_time=d1,
                          initial_probability=_P_MORE[fresh], probability_method="house_line", status="live",
                          origin=ORIGIN, prompt_version="house@v1"))

    d3 = (now + timedelta(days=3)).replace(hour=20, minute=0, second=0, microsecond=0)
    group = f"How many outlets will cover “{title}” by {d3:%a %-d %b}?"
    bands = [(n, n + 1), (n + 2, n + 3), (n + 4, 999)]
    for (lo, hi), p in zip(bands, _SPREAD[fresh]):
        label = f"{lo}+ outlets" if hi == 999 else f"{lo}–{hi} outlets"
        q = f"{group} ({label})"
        created.append(Market(story_id=story.id, template="MULTI_OPTION", question=q[:300], short_name=short_name(q),
                              rules_text=_rules(story.title) + f" This option wins if the count is {label}.",
                              resolution_source=f"outlets:{lo}-{hi}", close_time=d3, initial_probability=p,
                              probability_method="house_line", status="live", origin=ORIGIN,
                              prompt_version="house@v1", group_title=group[:300], option_label=label))
    return created


def ensure_questions(db: Session, now: datetime | None = None) -> int:
    """Give fresh stories without an open house question a new set. Returns the number of stories opened."""
    now = now or utcnow()
    open_ids = set(db.scalars(select(Market.story_id).where(Market.origin == ORIGIN, Market.status == "live",
                                                            Market.close_time > now)).all())
    room = min(PER_CYCLE, MAX_STORIES - len(open_ids))
    if room <= 0:
        return 0
    stories = db.scalars(select(Story).where(Story.status == "active", Story.is_demo.is_(False),
                                             Story.updated_at >= now - timedelta(hours=FRESH_HOURS))
                         .order_by(Story.updated_at.desc()).options(selectinload(Story.articles))).all()
    opened = 0
    for s in stories:
        if opened >= room:
            break
        if s.id in open_ids or not s.articles:
            continue
        ms = open_for(s, now)
        db.add_all(ms)
        db.add(StoryEvent(story_id=s.id, kind="opened", text=f"House questions opened ({len(ms)} picks)"))
        opened += 1
    db.commit()
    if opened:
        log.info("opened house questions on %s stories", opened)
    return opened


def propose_coverage(db: Session, m: Market) -> bool:
    """Settle a house question from the outlet count at its deadline."""
    spec = _SPEC.match(m.resolution_source or "")
    if not spec:
        return False
    lo, hi = int(spec.group(1)), int(spec.group(2))
    story = db.get(Story, m.story_id)
    db.refresh(story, ["articles"])
    count = outlets_by(story, m.close_time)
    won = lo <= count <= hi
    from .resolver import propose
    propose(db, m, "yes" if won else "no", 0.99, [],
            f"{count} outlet{'s' if count != 1 else ''} carried this story by the deadline.", "house-resolver")
    return True

