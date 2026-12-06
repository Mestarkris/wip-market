"""Admin: approve drafts, settle by hand, run the pipeline, make demo markets."""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from .. import resolver
from ..config import llm_provider
from ..db import Market, Story, StoryEvent, utcnow
from ..deps import admin, get_db
from ..deps import market_or_404 as _market
from ..drafting import draft_for_story
from ..ingest import get_or_create_source
from ..pipeline import run_news_cycle
from ..serialize import market_out, resolution_out

router = APIRouter()


# ---------- admin ----------
@router.get("/admin/drafts", dependencies=[Depends(admin)])
def drafts(db: Session = Depends(get_db)):
    ms = db.scalars(select(Market).where(Market.status == "draft").order_by(desc(Market.created_at))).all()
    return [market_out(m, with_story=True) for m in ms]


@router.get("/admin/markets", dependencies=[Depends(admin)])
def admin_markets(db: Session = Depends(get_db)):
    ms = db.scalars(select(Market).where(Market.status.not_in(["draft", "rejected"]))
                    .order_by(desc(Market.created_at)).limit(200)).all()
    return [market_out(m, with_story=True) for m in ms]


@router.post("/admin/markets/{market_id}/approve", dependencies=[Depends(admin)])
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


@router.post("/admin/markets/{market_id}/reject", dependencies=[Depends(admin)])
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


@router.post("/admin/markets/{market_id}/propose", dependencies=[Depends(admin)])
def admin_propose(market_id: int, body: ProposeIn, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    if m.status != "live":
        raise HTTPException(400, f"market is {m.status}")
    try:
        return resolution_out(resolver.propose(db, m, body.outcome, body.confidence, body.evidence_urls,
                                               body.reasoning, "admin"))
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/admin/markets/{market_id}/ai-propose", dependencies=[Depends(admin)])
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


@router.post("/admin/markets/{market_id}/finalize", dependencies=[Depends(admin)])
def admin_finalize(market_id: int, body: FinalizeIn, db: Session = Depends(get_db)):
    try:
        return resolution_out(resolver.finalize(db, _market(db, market_id), body.outcome))
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/admin/run-cycle", dependencies=[Depends(admin)])
def run_cycle(db: Session = Depends(get_db)):
    return {"news": run_news_cycle(db), "resolution": resolver.run_resolution_cycle(db)}


@router.post("/admin/stories/{story_id}/redraft", dependencies=[Depends(admin)])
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


@router.post("/admin/markets/manual", dependencies=[Depends(admin)])
def manual_market(body: ManualMarketIn, db: Session = Depends(get_db)):
    """Create a story + approved market by hand (labeled DEMO by default) for demos and testing."""
    from ..rules import short_name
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
