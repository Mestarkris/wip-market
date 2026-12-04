"""Story -> market drafts. Claude when available, otherwise a conservative heuristic (CONFIRMATION only).

Every draft lands in the admin approval queue (status "draft"); nothing goes on-chain without approval.
"""
import logging
from datetime import datetime, timedelta

from dateutil import parser as dtparser
from sqlalchemy.orm import Session

from . import llm
from .config import claude_enabled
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


def analyze_with_claude(story: Story, now: datetime) -> StoryAnalysis:
    template, _ = llm.load_prompt("draft_markets")
    prompt = (template.replace("{now_iso}", now.isoformat(timespec="minutes"))
              .replace("{independent_sources}", str(independent_sources(story)))
              .replace("{articles}", _articles_block(story)))
    return llm.parse(prompt, StoryAnalysis, effort="medium")


def heuristic_drafts(story: Story, now: datetime) -> StoryAnalysis:
    """No-LLM fallback: only a confirmation market for rumour-stage stories."""
    lead = story.articles[0]
    stage = guess_stage(lead.title)
    drafts = []
    if stage == "RUMOUR":
        deadline = (now + timedelta(days=7)).replace(hour=23, minute=59, second=0, microsecond=0)
        claim = lead.title.rstrip(".?!")
        drafts.append({
            "template": "CONFIRMATION",
            "question": f"Will an official source confirm this report by {deadline:%d %b %Y}: \"{claim}\"?",
            "short_name": f"Confirmed? {claim}",
            "rules_text": "YES if the company, person or regulator named in the report officially confirms it "
                          "(press release, filing or on-record statement) before the deadline. Otherwise NO.",
            "resolution_source": "Official statement from the party named in the report",
            "close_time_iso": deadline.isoformat(), "initial_probability": 0.5,
            "probability_method": "model_estimate", "follow_up_if": "none"})
    return StoryAnalysis(title=story.title[:90], category=story.category, stage=stage, key_claim=lead.title,
                         ethics_flags=[], market_worthy=bool(drafts), reasons=["heuristic mode (no Claude key)"],
                         drafts=drafts)


def draft_for_story(db: Session, story: Story, now: datetime | None = None) -> list[Market]:
    now = now or utcnow()
    origin, version = "heuristic", "heuristic@v1"
    try:
        if claude_enabled():
            analysis = analyze_with_claude(story, now)
            origin, version = "claude", llm.load_prompt("draft_markets")[1]
        else:
            analysis = heuristic_drafts(story, now)
    except llm.RefusedError as exc:
        log.warning("story %s refused: %s", story.id, exc)
        story.status, story.analyzed_article_count = "blocked", len(story.articles)
        db.commit()
        return []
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
