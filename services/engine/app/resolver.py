"""Optimistic resolution: propose with evidence -> dispute window -> final -> keeper resolves on-chain."""
import logging
import re
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import llm
from . import prices
from .config import DISPUTE_WINDOW_SECS, llm_provider
from .db import Market, Resolution, StoryEvent, utcnow
from .schemas import ResolutionOut
from .house import propose_coverage

log = logging.getLogger("wip.resolver")
MIN_CONFIDENCE = 0.8


def propose(db: Session, market: Market, outcome: str, confidence: float, evidence: list[str], reasoning: str,
            proposer: str, now: datetime | None = None) -> Resolution:
    now = now or utcnow()
    if market.resolution:
        raise ValueError("market already has a resolution")
    if outcome not in ("yes", "no"):
        raise ValueError("outcome must be yes or no")
    r = Resolution(market_id=market.id, outcome=outcome, confidence=confidence, evidence_urls="\n".join(evidence),
                   reasoning=reasoning, proposer=proposer, proposed_at=now,
                   dispute_until=now + timedelta(seconds=DISPUTE_WINDOW_SECS))
    market.status = "proposed"
    market.resolution = r
    db.add(r)
    db.add(StoryEvent(story_id=market.story_id, kind="proposed",
                      text=f"Proposed {outcome.upper()} for “{market.question}” ({confidence:.0%} confidence)"))
    db.commit()
    if outcome == "yes" and market.group_title:
        # one option won, so every other option in the group loses
        siblings = db.scalars(select(Market).where(Market.story_id == market.story_id, Market.group_title == market.group_title,
                                                   Market.id != market.id, Market.status == "live")).all()
        for sib in siblings:
            if not sib.resolution:
                propose(db, sib, "no", confidence, evidence, f"“{market.option_label}” won this question", proposer, now)
    return r


def ai_propose(db: Session, market: Market) -> Resolution | None:
    template, _ = llm.load_prompt("resolve_market")
    prompt = (template.replace("{now_iso}", utcnow().isoformat(timespec="minutes"))
              .replace("{question}", market.question).replace("{rules_text}", market.rules_text)
              .replace("{resolution_source}", market.resolution_source)
              .replace("{close_time}", market.close_time.isoformat(timespec="minutes")))
    notes, urls = llm.research(prompt, query=_search_query(market.question))
    if not notes.strip():
        return None
    out: ResolutionOut = llm.parse(
        f"Today is {utcnow():%Y-%m-%d %H:%M} UTC. Using ONLY these research notes, answer the market. "
        f"Say 'unclear' unless the notes clearly settle it.\n\nQuestion: {market.question}\nRules: "
        f"{market.rules_text}\n\nNotes:\n{notes}\n\nURLs seen:\n" + "\n".join(urls), ResolutionOut, effort="low")
    if out.outcome == "unclear" or out.confidence < MIN_CONFIDENCE:
        log.info("market %s unclear (%s, %.2f)", market.id, out.outcome, out.confidence)
        return None
    return propose(db, market, out.outcome, out.confidence, out.evidence_urls or urls[:5], out.reasoning_summary,
                   "ai-resolver")


def _search_query(question: str) -> str:
    q = re.sub(r"\bby \d{1,2} \w+ \d{4}\b|\?|^Will\s+", " ", question, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", q).strip()[:150]


def price_propose(db: Session, market: Market) -> Resolution | None:
    """PRICE_THRESHOLD markets resolve from the free CoinGecko price, no model needed."""
    spec = prices.parse_spec(market.resolution_source)
    if not spec:
        return None
    coin, op, threshold = spec
    price = prices.spot_usd(coin)
    if price is None:
        return None
    yes = price >= threshold if op == ">=" else price <= threshold
    return propose(db, market, "yes" if yes else "no", 0.99, [prices.source_url(coin)],
                   f"CoinGecko {coin}/USD was {price:,.2f} at check time; threshold {op} {threshold:,.2f}.",
                   "price-resolver")


def dispute(db: Session, market: Market, reason: str) -> Resolution:
    r = market.resolution
    if not r or r.final:
        raise ValueError("nothing to dispute")
    if utcnow() > r.dispute_until:
        raise ValueError("dispute window closed")
    r.disputed, r.dispute_reason = True, reason[:2000]
    db.add(StoryEvent(story_id=market.story_id, kind="disputed", text=f"Resolution disputed: {reason[:200]}"))
    db.commit()
    return r


def finalize(db: Session, market: Market, outcome: str | None = None, now: datetime | None = None) -> Resolution:
    """Finalize after the window (or by admin arbitration, which may override the outcome)."""
    now = now or utcnow()
    r = market.resolution
    if not r or r.final:
        raise ValueError("nothing to finalize")
    if outcome:
        r.outcome, r.proposer = outcome, f"{r.proposer}+admin"
    r.final, r.finalized_at = True, now
    market.status = "final"
    db.add(StoryEvent(story_id=market.story_id, kind="resolved",
                      text=f"Resolved {r.outcome.upper()}: “{market.question}”"))
    _score_source(market, r.outcome)
    _unlock_children(db, market, r.outcome)
    db.commit()
    return r


def _score_source(market: Market, outcome: str) -> None:
    """Confirmation markets grade the outlet that first reported the claim."""
    if market.template == "CONFIRMATION" and market.claim_source:
        market.claim_source.calls += 1
        market.claim_source.correct += 1 if outcome == "yes" else 0


def _unlock_children(db: Session, parent: Market, outcome: str) -> None:
    children = db.scalars(select(Market).where(Market.parent_market_id == parent.id, Market.status == "locked")).all()
    for c in children:
        if c.required_parent_outcome == outcome:
            now = utcnow()
            if c.close_time - now < timedelta(minutes=10):
                # deadline was set relative to drafting time; keep the same open window from the unlock moment
                c.close_time = now + max(c.close_time - c.created_at, timedelta(minutes=10))
            c.status = "approved"   # keeper will create it on-chain
            db.add(StoryEvent(story_id=c.story_id, kind="unlocked", text=f"Follow-up unlocked: “{c.question}”"))
        else:
            c.status = "voided"


def run_resolution_cycle(db: Session) -> dict:
    """Propose for live markets past their deadline; auto-finalize undisputed proposals after the window."""
    now = utcnow()
    stats = {"proposed": 0, "finalized": 0}
    due = db.scalars(select(Market).where(Market.status == "live", Market.close_time <= now)).all()
    ai_on = llm_provider() != "none"
    for m in due:
        if m.resolution:
            continue   # settled by a sibling option earlier in this loop
        try:
            if m.origin == "house" and propose_coverage(db, m):
                stats["proposed"] += 1
            elif m.template == "PRICE_THRESHOLD" and price_propose(db, m):
                stats["proposed"] += 1
            elif ai_on and m.origin != "house" and m.template != "PRICE_THRESHOLD" and ai_propose(db, m):
                stats["proposed"] += 1
        except Exception as exc:
            log.warning("resolver failed for market %s: %s", m.id, exc)
    pending = db.scalars(select(Resolution).where(Resolution.final.is_(False), Resolution.disputed.is_(False),
                                                  Resolution.dispute_until <= now)).all()
    for r in pending:
        finalize(db, r.market, now=now)
        stats["finalized"] += 1
    from .combos import settle
    stats["combos"] = settle(db)
    return stats
