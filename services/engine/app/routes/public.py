"""Stories, markets, sources and disputes: what anyone can read."""
import time

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import desc, exists, func, select
from sqlalchemy.orm import Session, selectinload

from .. import cache, resolver
from ..config import llm_provider
from ..db import Combo, ComboLeg, Market, PriceSnapshot, SessionLocal, Source, Story
from ..deps import get_db
from ..deps import market_or_404 as _market
from ..serialize import iso, market_out, resolution_out, source_out, story_out

router = APIRouter()


# ---------- public ----------
news_read_at = time.time()      # when the worker last finished a round of news (set in main.py)


@router.get("/health")
def health():
    # news_age_secs: scripts/serve-public.sh restarts the engine when this grows too old
    return {"ok": True, "news_age_secs": int(time.time() - news_read_at), "drafter": llm_provider() if llm_provider() != "none" else "rules"}


def _stories(category: str | None, limit: int, with_markets_only: bool):
    # stories you can still bet on come first, so a burst of fresh headlines never pushes them out of the list
    bettable = exists().where(Market.story_id == Story.id, Market.status.in_(("live", "approved", "locked")))
    q = (select(Story).where(Story.status == "active").order_by(desc(bettable), desc(Story.updated_at)).limit(min(limit, 200))
         .options(selectinload(Story.articles), selectinload(Story.first_source),   # avoid one query per story
                  selectinload(Story.markets).selectinload(Market.claim_source),
                  selectinload(Story.markets).selectinload(Market.resolution)))
    if category:
        q = q.where(Story.category == category)
    with SessionLocal() as db:
        stories = [story_out(s) for s in db.scalars(q).all()]
    if with_markets_only:
        stories = [s for s in stories if s["markets"]]
    return stories


STORIES_KEY = "stories:None:150:False"      # exactly what the website asks for (apps/web/src/lib/api.ts)
cache.register(STORIES_KEY, lambda: _stories(None, 150, False))


@router.get("/stories")
def list_stories(request: Request, category: str | None = None, limit: int = 50, with_markets_only: bool = False):
    # kept ready and rebuilt in the background (see cache.py): readers never wait for the database
    key = f"stories:{category}:{limit}:{with_markets_only}"
    return cache.respond(request, key, 45, lambda: _stories(category, limit, with_markets_only))


@router.get("/stories/{story_id}")
def get_story(story_id: int, db: Session = Depends(get_db)):
    s = db.get(Story, story_id)
    if not s:
        raise HTTPException(404, "story not found")
    return story_out(s, full=True)


def _markets(statuses: tuple[str, ...]):
    with SessionLocal() as db:
        ms = db.scalars(select(Market).where(Market.status.in_(statuses)).order_by(desc(Market.created_at))
                        .options(selectinload(Market.story), selectinload(Market.claim_source),
                                 selectinload(Market.resolution))).all()
        return [market_out(m, with_story=True) for m in ms]


@router.get("/markets")
def list_markets(request: Request, status: str = "live"):
    statuses = tuple(sorted(status.split(",")))
    return cache.respond(request, "markets:" + ",".join(statuses), 45, lambda: _markets(statuses))


for _st in (("live",), ("live", "proposed")):
    cache.register("markets:" + ",".join(_st), lambda _st=_st: _markets(_st))


@router.get("/markets/{market_id}")
def get_market(market_id: int, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    snaps = db.scalars(select(PriceSnapshot).where(PriceSnapshot.market_id == m.id).order_by(PriceSnapshot.at)).all()
    out = market_out(m, with_story=True)
    out["snapshots"] = [{"yes_price": p.yes_price, "at": p.at.isoformat() + "Z"} for p in snaps]
    out["events"] = [{"kind": e.kind, "text": e.text, "url": e.url, "at": e.at.isoformat() + "Z"}
                     for e in m.story.events]
    out["children"] = [market_out(c) for c in db.scalars(select(Market).where(Market.parent_market_id == m.id))]
    return out


@router.get("/markets/by-pubkey/{pubkey}")
def market_by_pubkey(pubkey: str, db: Session = Depends(get_db)):
    m = db.scalar(select(Market).where(Market.onchain_pubkey == pubkey))
    if not m:
        raise HTTPException(404, "market not found")
    return market_out(m, with_story=True)


@router.get("/sources/leaderboard")
def leaderboard(db: Session = Depends(get_db)):
    srcs = db.scalars(select(Source)).all()
    ranked = sorted(srcs, key=lambda s: (s.calls > 0, s.score, s.calls), reverse=True)
    return [source_out(s) for s in ranked[:100]]


class DisputeIn(BaseModel):
    reason: str = Field(min_length=10, max_length=2000)


@router.post("/markets/{market_id}/dispute")
def dispute(market_id: int, body: DisputeIn, db: Session = Depends(get_db)):
    try:
        return resolution_out(resolver.dispute(db, _market(db, market_id), body.reason))
    except ValueError as e:
        raise HTTPException(400, str(e))



# ---------- question pages: one question (a group of options) with its history, stats and activity ----------
_LIVE_BETS = ("open", "settled", "paying", "paid")


def _stats(db: Session, ids: list[int]) -> dict[int, dict]:
    rows = db.execute(select(ComboLeg.market_id, func.count(Combo.id), func.coalesce(func.sum(Combo.stake), 0.0))
                      .join(Combo, Combo.id == ComboLeg.combo_id)
                      .where(ComboLeg.market_id.in_(ids), Combo.status.in_(_LIVE_BETS))
                      .group_by(ComboLeg.market_id)).all()
    return {mid: {"bets": n, "staked": round(st, 2)} for mid, n, st in rows}


@router.get("/stats/markets")
def market_stats(db: Session = Depends(get_db)):
    """Bets and money staked on every open question option, for card footers."""
    ids = list(db.scalars(select(Market.id).where(Market.status == "live")).all())
    return {str(k): v for k, v in _stats(db, ids).items()} if ids else {}


@router.get("/questions/{market_id}")
def question(market_id: int, db: Session = Depends(get_db)):
    """A question page: every option of the group this market belongs to, price history, stats and recent bets."""
    from ..combos import short_wallet
    m = _market(db, market_id)
    opts = [m] if not m.group_title else db.scalars(
        select(Market).where(Market.story_id == m.story_id, Market.group_title == m.group_title).order_by(Market.id)).all()
    ids = [o.id for o in opts]
    snaps = db.scalars(select(PriceSnapshot).where(PriceSnapshot.market_id.in_(ids)).order_by(PriceSnapshot.at)).all()
    stats = _stats(db, ids)
    legs = db.execute(select(ComboLeg, Combo).join(Combo, Combo.id == ComboLeg.combo_id)
                      .where(ComboLeg.market_id.in_(ids), Combo.status.in_(_LIVE_BETS))
                      .order_by(Combo.created_at.desc()).limit(30)).all()
    s = m.story
    return {
        "story": story_out(s, full=True),
        "title": m.group_title or m.question,
        "options": [{**market_out(o), "history": [{"p": p.yes_price, "at": iso(p.at)} for p in snaps if p.market_id == o.id],
                     "bets": stats.get(o.id, {}).get("bets", 0), "staked": stats.get(o.id, {}).get("staked", 0.0)}
                    for o in opts],
        "activity": [{"at": iso(c.created_at), "wallet": short_wallet(c.wallet), "market_id": leg.market_id,
                      "label": leg.market.option_label or ("Yes" if leg.side == "yes" else "No"), "side": leg.side,
                      "odds": leg.odds, "stake": c.stake, "picks": len(c.legs), "result": c.result} for leg, c in legs],
        "integrity": _integrity(m, opts),
    }


def _integrity(m: Market, opts: list[Market]) -> dict:
    """Everything needed to check this question independently: the recipe, its hash and where it was sealed.
    Only the options sealed together count (an old voided question can share a title within a story)."""
    from .. import integrity
    if m.recipe_hash:
        opts = [o for o in opts if o.recipe_hash == m.recipe_hash]
    first = m
    recipe = integrity.recipe(opts)
    return {"recipe": recipe, "recipe_hash": first.recipe_hash, "matches": integrity.recipe_hash(opts) == first.recipe_hash,
            "seal_sig": first.seal_sig or None, "sealed_at": iso(first.sealed_at), "memo_prefix": "wip-seal:v1",
            "cheat_usd": first.cheat_usd, "cheat_label": first.cheat_label, "free_play": integrity.is_free_play(first),
            "threshold_usd": integrity.threshold(), "multiple": integrity.CHEAT_MULTIPLE}
