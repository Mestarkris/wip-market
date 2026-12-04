"""Story -> market drafts: a model when one is configured (free OpenAI-compatible or Claude), otherwise free rules.

Every draft lands in the admin approval queue (status "draft"); nothing goes on-chain without approval.
"""
import logging
import re
from datetime import datetime, timedelta

from dateutil import parser as dtparser
from sqlalchemy.orm import Session

from . import llm, prices
from .config import llm_provider
from .db import Market, Story, StoryEvent, utcnow
from .rules import clamp_probability, ethics_flags, guess_stage, short_name, validate_draft
from .schemas import StoryAnalysis

log = logging.getLogger("wip.drafting")
REANALYZE_AFTER_NEW_ARTICLES = 2


def independent_sources(story: Story) -> int:
    return len({a.outlet for a in story.articles})


def needs_analysis(story: Story) -> bool:
    if story.status != "active":
        return False
    n = len(story.articles)
    return story.analyzed_article_count == 0 or n - story.analyzed_article_count >= REANALYZE_AFTER_NEW_ARTICLES


def _articles_block(story: Story) -> str:
    lines = []
    for a in story.articles[-12:]:
        lines.append(f"- [{a.published_at:%Y-%m-%d %H:%M} UTC] {a.outlet} — {a.title}\n  {a.summary[:500]}\n  {a.url}")
    return "\n".join(lines)


def _existing_questions(story: Story) -> set[str]:
    return {m.question.lower().strip() for m in story.markets if m.status != "rejected"}


def analyze_with_model(story: Story, now: datetime) -> StoryAnalysis:
    template, _ = llm.load_prompt("draft_markets")
    prompt = (template.replace("{now_iso}", now.isoformat(timespec="minutes"))
              .replace("{independent_sources}", str(independent_sources(story)))
              .replace("{articles}", _articles_block(story)))
    return llm.parse(prompt, StoryAnalysis, effort="medium")


_OUTLET_SUFFIX = re.compile(r"\s+[-|–—]\s+[^-|–—]{2,40}$")
_PREFIX = re.compile(r"^(exclusive|breaking|report|analysis|update|watch|live)\s*[:|-]\s*", re.IGNORECASE)
_INTENT = re.compile(
    r"^(?P<subj>[A-Z0-9][^,:;'‘’\"]{1,50}?)\s+(?:is |are )?(?:reportedly )?"
    r"(?:in talks to|plans? to|planning to|set to|expected to|aims? to|seeks? to|poised to|will|to)\s+"
    r"(?P<rest>[a-z][^,:;?]{3,90})$")
# an unconfirmed *event* (not an opinion or forecast): what a CONFIRMATION market can settle
_RUMOUR_EVENT = re.compile(
    r"\b(reportedly|sources? (say|said|tell|told)|people familiar|in talks|in discussions|leak(ed|s)?|"
    r"according to (a )?reports?|reports? (says?|that)|considering|exploring|weighs|nears?|plans? to)\b",
    re.IGNORECASE)
_NOT_NEWS = re.compile(r"^(how|why|what|when|where|who|this|these|here'?s|here’s|watch|opinion)\b|\?|\b(could|might) be\b",
                       re.IGNORECASE)
HEURISTIC_VERSION = "heuristic@v2"


def clean_headline(title: str) -> str:
    t = _PREFIX.sub("", title.strip())
    t = _OUTLET_SUFFIX.sub("", t)
    return t.strip().rstrip(".?!").strip("\"'“”")


def intent_question(claim: str, deadline: datetime) -> str | None:
    """'Apple to buy Perplexity' -> 'Will Apple buy Perplexity by 3 Jan 2027?'"""
    m = _INTENT.match(claim)
    if not m:
        return None
    subj, rest = m.group("subj").strip(), m.group("rest").strip()
    if len(subj.split()) > 4 or len(rest.split()) > 12 or _NOT_NEWS.search(claim) \
            or re.search(r"\b(says?|said|opens?|adds?|is|are|was|were)\b", subj, re.IGNORECASE):
        return None
    return f"Will {subj} {rest} by {deadline:%-d %b %Y}?"


def _end_of_day(now: datetime, days: int) -> datetime:
    return (now + timedelta(days=days)).replace(hour=23, minute=59, second=0, microsecond=0)


def heuristic_drafts(story: Story, now: datetime) -> StoryAnalysis:
    """Free, rules-only drafting (no model). Produces up to three drafts:

    1. CONFIRMATION for rumour-stage claims ("Will X be officially confirmed by D?").
    2. BINARY_DEADLINE when the headline states an intent ("X to buy Y") and >= 2 outlets carry it;
       for a rumour it becomes the follow-up that opens only if the confirmation market resolves YES.
    3. PRICE_THRESHOLD for crypto stories, priced from the free CoinGecko API and resolved from it.
    """
    if not story.articles:
        return StoryAnalysis(title=story.title[:90], category=story.category, stage=story.stage, key_claim="",
                             ethics_flags=[], market_worthy=False, reasons=["no articles"], drafts=[])
    lead = story.articles[0]
    claim = clean_headline(lead.title)
    stage = guess_stage(" ".join(a.title for a in story.articles[:5]))
    n_sources = independent_sources(story)
    drafts: list[dict] = []

    if _RUMOUR_EVENT.search(lead.title) and not _NOT_NEWS.search(claim):
        d = _end_of_day(now, 7)
        drafts.append({
            "template": "CONFIRMATION",
            "question": f"Will \"{claim}\" be officially confirmed by {d:%-d %b %Y}?",
            "short_name": f"Confirmed? {claim}",
            "rules_text": "YES if the company, person or regulator named in the report confirms it on the record "
                          "(press release, filing or named statement) before the deadline. Denials, 'no comment' "
                          "or more anonymous reports count as NO.",
            "resolution_source": f"Official statement from the party named in the report (first seen: {lead.outlet})",
            "close_time_iso": d.isoformat(), "initial_probability": 0.45,
            "probability_method": "historical_base_rate", "follow_up_if": "none"})

    if n_sources >= 2:
        d = _end_of_day(now, 30)
        q = intent_question(claim, d)
        if q:
            drafts.append({
                "template": "BINARY_DEADLINE", "question": q, "short_name": q.removeprefix("Will ").rstrip("?"),
                "rules_text": "YES if credible reporting from at least two independent major outlets, or an official "
                              "statement, shows it has actually happened before the deadline. Announced plans, "
                              "pending deals or approvals still under review count as NO.",
                "resolution_source": "Official announcement or two independent major news outlets",
                "close_time_iso": d.isoformat(), "initial_probability": 0.35 if stage == "RUMOUR" else 0.5,
                "probability_method": "model_estimate",
                "follow_up_if": "yes" if drafts and stage == "RUMOUR" else "none"})

        coin = prices.detect_coin(" ".join(a.title for a in story.articles[:5]))
        if story.category == "crypto" and coin and len(drafts) < 3:
            coin_id, ticker = coin
            price = prices.spot_usd(coin_id)
            if price:
                threshold = prices.nice_threshold(price)
                d = _end_of_day(now, 7)
                drafts.append({
                    "template": "PRICE_THRESHOLD",
                    "question": f"Will {ticker} be at or above ${threshold:,.2f} on {d:%-d %b %Y} at 23:59 UTC?"
                                .replace(".00 ", " "),
                    "short_name": f"{ticker} ≥ ${threshold:,.0f} on {d:%-d %b}",
                    "rules_text": f"YES if the CoinGecko {ticker}/USD spot price at the first check after the deadline "
                                  f"is at or above ${threshold:,.2f}. Checked automatically; price at drafting time "
                                  f"was ${price:,.2f}.",
                    "resolution_source": prices.spec(coin_id, ">=", threshold),
                    "close_time_iso": d.isoformat(), "initial_probability": 0.3,
                    "probability_method": "model_estimate", "follow_up_if": "none"})

    reasons = [f"rules mode, {n_sources} outlet(s), stage {stage}"]
    return StoryAnalysis(title=claim[:90], category=story.category, stage=stage, key_claim=claim,
                         ethics_flags=[], market_worthy=bool(drafts), reasons=reasons, drafts=drafts)


def draft_for_story(db: Session, story: Story, now: datetime | None = None) -> list[Market]:
    now = now or utcnow()
    origin, version = "heuristic", HEURISTIC_VERSION
    provider = llm_provider()
    try:
        if provider != "none":
            analysis = analyze_with_model(story, now)
            origin = "claude" if provider == "claude" else "free-llm"
            version = llm.load_prompt("draft_markets")[1]
        else:
            analysis = heuristic_drafts(story, now)
    except llm.RefusedError as exc:
        log.warning("story %s refused: %s", story.id, exc)
        story.status, story.analyzed_article_count = "blocked", len(story.articles)
        db.commit()
        return []
    except Exception as exc:   # free endpoints rate-limit; fall back to rules instead of skipping the story
        log.warning("model drafting failed for story %s (%s); using rules", story.id, exc)
        analysis = heuristic_drafts(story, now)
    story.analyzed_article_count = len(story.articles)
    if analysis.stage != story.stage:
        db.add(StoryEvent(story_id=story.id, kind="stage", text=f"Stage: {story.stage} → {analysis.stage}"))
        story.stage = analysis.stage
    story.title, story.category = analysis.title or story.title, analysis.category
    flags = analysis.ethics_flags + ethics_flags(f"{analysis.title} {analysis.key_claim}")
    if flags:
        story.status, story.ethics_flags = "blocked", ",".join(flags)
        db.commit()
        return []
    if not analysis.market_worthy:
        db.commit()
        return []

    created: list[Market] = []
    seen = _existing_questions(story)
    primary: Market | None = None
    for i, d in enumerate(analysis.drafts[:3]):
        try:
            close = dtparser.isoparse(d.close_time_iso).replace(tzinfo=None)
        except (ValueError, OverflowError):
            continue
        problems = validate_draft(d.template, d.question, close, now, independent_sources(story))
        if d.template == "PRICE_THRESHOLD" and db.query(Market).filter(
                Market.question == d.question.strip(), Market.status != "rejected").first():
            continue    # one price market per coin/threshold/day, not one per crypto story
        if problems or d.question.lower().strip() in seen:
            log.info("draft rejected for story %s: %s", story.id, problems or "duplicate")
            continue
        is_follow_up = d.follow_up_if in ("yes", "no") and primary is not None
        m = Market(story_id=story.id, template=d.template, question=d.question.strip(),
                   short_name=short_name(d.short_name or d.question), rules_text=d.rules_text,
                   resolution_source=d.resolution_source, close_time=close,
                   initial_probability=clamp_probability(d.initial_probability),
                   probability_method=d.probability_method, origin=origin, prompt_version=version,
                   claim_source_id=story.first_source_id if d.template == "CONFIRMATION" else None,
                   parent_market_id=primary.id if is_follow_up else None,
                   required_parent_outcome=d.follow_up_if if is_follow_up else None)
        db.add(m)
        db.flush()
        if i == 0 or primary is None:
            primary = m
        created.append(m)
    db.commit()
    return created


def run_drafting(db: Session, stories: list[Story]) -> int:
    n = 0
    for s in stories:
        if needs_analysis(s):
            n += len(draft_for_story(db, s))
    return n
