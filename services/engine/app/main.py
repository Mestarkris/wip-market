"""WIP Market engine API (FastAPI)."""
import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from datetime import timedelta

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session, selectinload

from . import bot, extras
from . import combos as C
from . import resolver
from .config import (ADMIN_TOKEN, COMBO_EDGE, COMBO_MAX_ODDS, COMBO_MAX_PAYOUT, COMBO_QUOTE_SECS, CORS_ORIGINS,
                     INGEST_INTERVAL_SECS, KEEPER_PUBKEY, KEEPER_TOKEN, USDC_MINT, llm_provider)
from .db import Combo, Market, PriceSnapshot, SessionLocal, Source, Story, StoryEvent, init_db, utcnow
from .drafting import draft_for_story
from .ingest import get_or_create_source
from .pipeline import run_news_cycle
from .serialize import iso, market_out, resolution_out, source_out, story_out

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("wip.api")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def admin(x_admin_token: str = Header(default="")):
    if x_admin_token != ADMIN_TOKEN:
        raise HTTPException(401, "admin token required")


def keeper(x_keeper_token: str = Header(default="")):
    if x_keeper_token != KEEPER_TOKEN:
        raise HTTPException(401, "keeper token required")


def _worker(stop: threading.Event):
    last_news = 0.0
    while not stop.is_set():
        try:
            with SessionLocal() as db:
                if time.time() - last_news >= INGEST_INTERVAL_SECS:
                    run_news_cycle(db)
                    last_news = time.time()
                for step in (lambda: extras.ensure_flash(db), lambda: extras.feature(db), lambda: bot.run(db)):
                    try:
                        step()
                    except Exception:
                        log.exception("extras step failed")
                        db.rollback()
                resolver.run_resolution_cycle(db)
        except Exception:
            log.exception("worker cycle failed")
        stop.wait(30)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    stop = threading.Event()
    if os.getenv("WORKER", "1") == "1":
        threading.Thread(target=_worker, args=(stop,), daemon=True).start()
    yield
    stop.set()


app = FastAPI(title="WIP Market engine", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


def _market(db: Session, market_id: int) -> Market:
    m = db.get(Market, market_id)
    if not m:
        raise HTTPException(404, "market not found")
    return m


# ---------- public ----------
@app.get("/health")
def health():
    return {"ok": True, "drafter": llm_provider() if llm_provider() != "none" else "rules"}


@app.get("/stories")
def list_stories(category: str | None = None, limit: int = 50, with_markets_only: bool = False,
                 db: Session = Depends(get_db)):
    q = (select(Story).where(Story.status == "active").order_by(desc(Story.updated_at)).limit(min(limit, 200))
         .options(selectinload(Story.articles), selectinload(Story.first_source),   # avoid one query per story
                  selectinload(Story.markets).selectinload(Market.claim_source),
                  selectinload(Story.markets).selectinload(Market.resolution)))
    if category:
        q = q.where(Story.category == category)
    stories = [story_out(s) for s in db.scalars(q).all()]
    if with_markets_only:
        stories = [s for s in stories if s["markets"]]
    return stories


@app.get("/stories/{story_id}")
def get_story(story_id: int, db: Session = Depends(get_db)):
    s = db.get(Story, story_id)
    if not s:
        raise HTTPException(404, "story not found")
    return story_out(s, full=True)


@app.get("/markets")
def list_markets(status: str = "live", db: Session = Depends(get_db)):
    statuses = status.split(",")
    ms = db.scalars(select(Market).where(Market.status.in_(statuses)).order_by(desc(Market.created_at))).all()
    return [market_out(m, with_story=True) for m in ms]


@app.get("/markets/{market_id}")
def get_market(market_id: int, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    snaps = db.scalars(select(PriceSnapshot).where(PriceSnapshot.market_id == m.id).order_by(PriceSnapshot.at)).all()
    out = market_out(m, with_story=True)
    out["snapshots"] = [{"yes_price": p.yes_price, "at": p.at.isoformat() + "Z"} for p in snaps]
    out["events"] = [{"kind": e.kind, "text": e.text, "url": e.url, "at": e.at.isoformat() + "Z"}
                     for e in m.story.events]
    out["children"] = [market_out(c) for c in db.scalars(select(Market).where(Market.parent_market_id == m.id))]
    return out


@app.get("/markets/by-pubkey/{pubkey}")
def market_by_pubkey(pubkey: str, db: Session = Depends(get_db)):
    m = db.scalar(select(Market).where(Market.onchain_pubkey == pubkey))
    if not m:
        raise HTTPException(404, "market not found")
    return market_out(m, with_story=True)


@app.get("/sources/leaderboard")
def leaderboard(db: Session = Depends(get_db)):
    srcs = db.scalars(select(Source)).all()
    ranked = sorted(srcs, key=lambda s: (s.calls > 0, s.score, s.calls), reverse=True)
    return [source_out(s) for s in ranked[:100]]


class DisputeIn(BaseModel):
    reason: str = Field(min_length=10, max_length=2000)


@app.post("/markets/{market_id}/dispute")
def dispute(market_id: int, body: DisputeIn, db: Session = Depends(get_db)):
    try:
        return resolution_out(resolver.dispute(db, _market(db, market_id), body.reason))
    except ValueError as e:
        raise HTTPException(400, str(e))


# ---------- admin ----------
@app.get("/admin/drafts", dependencies=[Depends(admin)])
def drafts(db: Session = Depends(get_db)):
    ms = db.scalars(select(Market).where(Market.status == "draft").order_by(desc(Market.created_at))).all()
    return [market_out(m, with_story=True) for m in ms]


@app.get("/admin/markets", dependencies=[Depends(admin)])
def admin_markets(db: Session = Depends(get_db)):
    ms = db.scalars(select(Market).where(Market.status.not_in(["draft", "rejected"]))
                    .order_by(desc(Market.created_at)).limit(200)).all()
    return [market_out(m, with_story=True) for m in ms]


@app.post("/admin/markets/{market_id}/approve", dependencies=[Depends(admin)])
def approve(market_id: int, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    if m.status != "draft":
        raise HTTPException(400, f"market is {m.status}")
    parent = db.get(Market, m.parent_market_id) if m.parent_market_id else None
    if parent and not (parent.resolution and parent.resolution.final):
        m.status = "locked"
    elif parent and parent.resolution.outcome != m.required_parent_outcome:
        m.status = "voided"
    else:
        m.status = "approved"
    db.commit()
    return market_out(m)


@app.post("/admin/markets/{market_id}/reject", dependencies=[Depends(admin)])
def reject(market_id: int, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    m.status = "rejected"
    db.commit()
    return market_out(m)


class ProposeIn(BaseModel):
    outcome: str = Field(pattern="^(yes|no)$")
    confidence: float = Field(ge=0, le=1, default=1.0)
    evidence_urls: list[str] = []
    reasoning: str = ""


@app.post("/admin/markets/{market_id}/propose", dependencies=[Depends(admin)])
def admin_propose(market_id: int, body: ProposeIn, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    if m.status != "live":
        raise HTTPException(400, f"market is {m.status}")
    try:
        return resolution_out(resolver.propose(db, m, body.outcome, body.confidence, body.evidence_urls,
                                               body.reasoning, "admin"))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/admin/markets/{market_id}/ai-propose", dependencies=[Depends(admin)])
def admin_ai_propose(market_id: int, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    if m.template == "PRICE_THRESHOLD":
        r = resolver.price_propose(db, m)
    elif llm_provider() == "none":
        raise HTTPException(400, "No AI configured: set LLM_API_KEY (free Gemini key) or propose manually")
    else:
        r = resolver.ai_propose(db, m)
    return resolution_out(r) if r else {"outcome": "unclear"}


class FinalizeIn(BaseModel):
    outcome: str | None = Field(default=None, pattern="^(yes|no)$")


@app.post("/admin/markets/{market_id}/finalize", dependencies=[Depends(admin)])
def admin_finalize(market_id: int, body: FinalizeIn, db: Session = Depends(get_db)):
    try:
        return resolution_out(resolver.finalize(db, _market(db, market_id), body.outcome))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/admin/run-cycle", dependencies=[Depends(admin)])
def run_cycle(db: Session = Depends(get_db)):
    return {"news": run_news_cycle(db), "resolution": resolver.run_resolution_cycle(db)}


@app.post("/admin/stories/{story_id}/redraft", dependencies=[Depends(admin)])
def redraft(story_id: int, db: Session = Depends(get_db)):
    s = db.get(Story, story_id)
    if not s:
        raise HTTPException(404, "story not found")
    s.status = "active"
    return [market_out(m) for m in draft_for_story(db, s)]


class OptionIn(BaseModel):
    label: str = Field(min_length=1, max_length=80)
    probability: float = Field(gt=0, lt=1)


class ManualMarketIn(BaseModel):
    story_title: str
    image_url: str = ""
    options: list[OptionIn] | None = Field(default=None, min_length=2, max_length=8)
    category: str = "other"
    question: str
    rules_text: str
    resolution_source: str
    minutes_open: int = Field(ge=10, le=60 * 24 * 90, default=30)
    initial_probability: float = Field(ge=0.05, le=0.95, default=0.5)
    template: str = "CONFIRMATION"
    source_handle: str = "demo.wip"
    follow_up_question: str | None = None
    follow_up_if: str = Field(default="yes", pattern="^(yes|no)$")
    is_demo: bool = True


@app.post("/admin/markets/manual", dependencies=[Depends(admin)])
def manual_market(body: ManualMarketIn, db: Session = Depends(get_db)):
    """Create a story + approved market by hand (labeled DEMO by default) for demos and testing."""
    from .rules import short_name
    src = get_or_create_source(db, body.source_handle)
    s = Story(title=body.story_title, category=body.category, stage="RUMOUR" if body.template == "CONFIRMATION" else "DEVELOPING", first_source_id=src.id,
              is_demo=body.is_demo, analyzed_article_count=1, image_url=body.image_url)
    db.add(s)
    db.flush()
    db.add(StoryEvent(story_id=s.id, kind="article", text=f"{src.handle}: {body.story_title}"))
    close = utcnow() + timedelta(minutes=body.minutes_open)
    if body.options:
        # One binary market per option; "Yes" on an option means that option wins. Probabilities are normalised.
        total = sum(o.probability for o in body.options)
        made = []
        for o in body.options:
            q = f"{body.question} ({o.label})"
            m = Market(story_id=s.id, template="MULTI_OPTION", question=q[:300], short_name=short_name(f"{o.label}: {body.question}"),
                       rules_text=f"{body.rules_text}\nThis option resolves Yes only if \"{o.label}\" is the outcome; every other option resolves No.",
                       resolution_source=body.resolution_source, close_time=close,
                       initial_probability=min(0.95, max(0.05, o.probability / total)), status="approved",
                       origin="demo" if body.is_demo else "manual", claim_source_id=src.id, is_demo=body.is_demo,
                       group_title=body.question, option_label=o.label)
            db.add(m)
            made.append(m)
        db.commit()
        return [market_out(m, with_story=True) for m in made]
    m = Market(story_id=s.id, template=body.template, question=body.question, short_name=short_name(body.question),
               rules_text=body.rules_text, resolution_source=body.resolution_source, close_time=close,
               initial_probability=body.initial_probability, status="approved",
               origin="demo" if body.is_demo else "manual", claim_source_id=src.id, is_demo=body.is_demo)
    db.add(m)
    db.flush()
    if body.follow_up_question:
        db.add(Market(story_id=s.id, template="BINARY_DEADLINE", question=body.follow_up_question,
                      short_name=short_name(body.follow_up_question), rules_text=body.rules_text,
                      resolution_source=body.resolution_source, close_time=close + timedelta(minutes=body.minutes_open),
                      status="locked", origin=m.origin, parent_market_id=m.id,
                      required_parent_outcome=body.follow_up_if, is_demo=body.is_demo))
    db.commit()
    return market_out(m, with_story=True)


# ---------- house combos ----------
_PUBKEY = r"^[1-9A-HJ-NP-Za-km-z]{32,44}$"


@app.get("/combos/config")
def combos_config():
    return {"house": KEEPER_PUBKEY, "mint": USDC_MINT, "edge": COMBO_EDGE, "max_payout": COMBO_MAX_PAYOUT,
            "max_odds": COMBO_MAX_ODDS, "min_legs": C.MIN_LEGS, "max_legs": C.MAX_LEGS, "quote_secs": COMBO_QUOTE_SECS}


class ComboLegIn(BaseModel):
    market_id: int
    side: str = Field(pattern="^(yes|no)$")


class QuoteIn(BaseModel):
    wallet: str = Field(pattern=_PUBKEY)
    stake: float
    legs: list[ComboLegIn]


@app.post("/combos/quote")
def combo_quote(body: QuoteIn, db: Session = Depends(get_db)):
    try:
        return C.combo_out(C.quote(db, body.wallet, body.stake, [(l.market_id, l.side) for l in body.legs]))
    except C.ComboError as e:
        raise HTTPException(400, str(e))


class PayIn(BaseModel):
    signature: str = Field(min_length=64, max_length=128)


@app.post("/combos/{combo_id}/pay")
def combo_pay(combo_id: int, body: PayIn, db: Session = Depends(get_db)):
    c = db.get(Combo, combo_id)
    if not c:
        raise HTTPException(404, "combo not found")
    try:
        return C.combo_out(C.confirm_payment(db, c, body.signature))
    except C.ComboError as e:
        raise HTTPException(400, str(e))


@app.get("/combos")
def list_combos(wallet: str = Query(pattern=_PUBKEY), db: Session = Depends(get_db)):
    cs = db.scalars(select(Combo).where(Combo.wallet == wallet, Combo.status != "quoted", Combo.status != "expired")
                    .order_by(Combo.created_at.desc()).limit(100)).all()
    return [C.combo_out(c) for c in cs]


@app.get("/wins")
def recent_wins(db: Session = Depends(get_db)):
    cs = db.scalars(select(Combo).where(Combo.status == "paid", Combo.result == "won")
                    .order_by(Combo.paid_at.desc()).limit(20)).all()
    return [{"id": c.id, "wallet": C.short_wallet(c.wallet), "payout": c.payout, "odds": c.odds, "legs": len(c.legs),
             "paid_at": iso(c.paid_at), "payout_sig": c.payout_sig} for c in cs]


@app.get("/keeper/combos-to-pay", dependencies=[Depends(keeper)])
def combos_to_pay(db: Session = Depends(get_db)):
    return [{"id": c.id, "wallet": c.wallet, "amount": c.payout, "result": c.result, "memo": f"wip-payout:{c.id}"}
            for c in C.to_pay(db)]


@app.post("/keeper/combos/{combo_id}/paying", dependencies=[Depends(keeper)])
def combo_paying(combo_id: int, db: Session = Depends(get_db)):
    """Claim a payout before sending it, so a crash can never pay the same combo twice."""
    c = db.get(Combo, combo_id)
    if not c or c.status != "settled" or not c.payout:
        raise HTTPException(409, "not payable")
    c.status = "paying"
    db.commit()
    return {"ok": True}


class PaidIn(BaseModel):
    signature: str


@app.post("/keeper/combos/{combo_id}/paid", dependencies=[Depends(keeper)])
def combo_paid(combo_id: int, body: PaidIn, db: Session = Depends(get_db)):
    c = db.get(Combo, combo_id)
    if not c or c.status != "paying":
        raise HTTPException(409, "not being paid")
    c.status, c.payout_sig, c.paid_at = "paid", body.signature, utcnow()
    db.commit()
    return C.combo_out(c)


# ---------- keeper ----------
@app.get("/keeper/to-create", dependencies=[Depends(keeper)])
def to_create(db: Session = Depends(get_db)):
    ms = db.scalars(select(Market).where(Market.status == "approved", Market.onchain_pubkey.is_(None))).all()
    return [market_out(m) for m in ms]


class CreatedIn(BaseModel):
    pubkey: str
    signature: str
    close_time: str | None = None


@app.post("/keeper/markets/{market_id}/created", dependencies=[Depends(keeper)])
def created(market_id: int, body: CreatedIn, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    m.onchain_pubkey, m.create_signature, m.status = body.pubkey, body.signature, "live"
    m.last_yes_price = m.initial_probability
    db.add(PriceSnapshot(market_id=m.id, yes_price=m.initial_probability))
    db.add(StoryEvent(story_id=m.story_id, kind="market", text=f"Market opened: “{m.question}”"))
    db.commit()
    return market_out(m)


@app.get("/keeper/to-resolve", dependencies=[Depends(keeper)])
def to_resolve(db: Session = Depends(get_db)):
    ms = db.scalars(select(Market).where(Market.status == "final", Market.onchain_pubkey.is_not(None))).all()
    return [market_out(m) for m in ms if m.resolution and not m.resolution.onchain_signature]


class ResolvedIn(BaseModel):
    signature: str


@app.post("/keeper/markets/{market_id}/resolved", dependencies=[Depends(keeper)])
def resolved(market_id: int, body: ResolvedIn, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    if not m.resolution:
        raise HTTPException(400, "no resolution")
    m.resolution.onchain_signature = body.signature
    db.commit()
    return market_out(m)


class SnapshotIn(BaseModel):
    market_id: int
    yes_price: float = Field(ge=0, le=1)


@app.post("/keeper/snapshots", dependencies=[Depends(keeper)])
def snapshots(body: list[SnapshotIn], db: Session = Depends(get_db)):
    for s in body:
        m = db.get(Market, s.market_id)
        if not m:
            continue
        if m.last_yes_price is None or abs(m.last_yes_price - s.yes_price) >= 0.002:
            db.add(PriceSnapshot(market_id=m.id, yes_price=s.yes_price))
        m.last_yes_price = s.yes_price
    db.commit()
    return {"ok": True}


# ---------- question of the day, free picks, players ----------
@app.get("/daily")
def daily(db: Session = Depends(get_db)):
    return extras.daily_out(db, extras.feature(db))


class FreePickIn(BaseModel):
    wallet: str = Field(pattern=_PUBKEY)
    market_id: int
    signature: str = Field(min_length=40, max_length=200)


@app.get("/daily/message")
def daily_message(market_id: int, db: Session = Depends(get_db)):
    row = extras.feature(db)
    if not row:
        raise HTTPException(404, "no question of the day")
    return {"message": extras.pick_message(row.day, market_id)}


@app.post("/daily/pick")
def daily_pick(body: FreePickIn, db: Session = Depends(get_db)):
    try:
        extras.free_pick(db, body.wallet, body.market_id, body.signature)
    except extras.ExtraError as e:
        raise HTTPException(400, str(e))
    return daily_me(body.wallet, db)


@app.get("/daily/me")
def daily_me(wallet: str = Query(pattern=_PUBKEY), db: Session = Depends(get_db)):
    from .db import FreePick
    picks = db.scalars(select(FreePick).where(FreePick.wallet == wallet)).all()
    out = extras.player_stats(picks)
    today = next((f for f in picks if f.day == extras.today()), None)
    out["today_market_id"] = today.market_id if today else None
    return out


@app.get("/players")
def players(db: Session = Depends(get_db)):
    return extras.players(db)


# ---------- cash out ----------
@app.get("/combos/{combo_id}/cashout")
def cashout_quote(combo_id: int, db: Session = Depends(get_db)):
    c = db.get(Combo, combo_id)
    if not c:
        raise HTTPException(404, "combo not found")
    value, why = extras.cashout_value(c)
    return {"value": value, "reason": why, "message": extras.cashout_message(c.id, value) if value else None}


class CashoutIn(BaseModel):
    value: float = Field(gt=0)
    signature: str = Field(min_length=40, max_length=200)


@app.post("/combos/{combo_id}/cashout")
def cashout(combo_id: int, body: CashoutIn, db: Session = Depends(get_db)):
    c = db.get(Combo, combo_id)
    if not c:
        raise HTTPException(404, "combo not found")
    try:
        return C.combo_out(extras.cash_out(db, c, body.value, body.signature))
    except extras.ExtraError as e:
        raise HTTPException(400, str(e))


# ---------- flash ----------
@app.get("/flash")
def flash(db: Session = Depends(get_db)):
    return {"open": [market_out(m) for m in extras.flash_open(db)],
            "recent": [market_out(m) for m in extras.flash_recent(db)]}


# ---------- embeds and bots ----------
@app.get("/embed/story/{story_id}")
def embed_story(story_id: int, db: Session = Depends(get_db)):
    s = db.get(Story, story_id)
    if not s:
        raise HTTPException(404, "story not found")
    out = story_out(s)
    out["markets"] = [m for m in out["markets"] if m["status"] == "live"][:6]
    return out
