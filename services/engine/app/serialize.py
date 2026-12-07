"""JSON views of DB objects for the API."""
from .db import Market, Resolution, Source, Story


def iso(dt):
    return dt.isoformat() + "Z" if dt else None


def source_out(s: Source | None):
    if not s:
        return None
    return {"id": s.id, "handle": s.handle, "name": s.name, "calls": s.calls, "correct": s.correct,
            "score": round(s.score, 4)}


def resolution_out(r: Resolution | None):
    if not r:
        return None
    return {"outcome": r.outcome, "confidence": r.confidence, "evidence_urls": [u for u in r.evidence_urls.split("\n") if u],
            "reasoning": r.reasoning, "proposer": r.proposer, "proposed_at": iso(r.proposed_at),
            "dispute_until": iso(r.dispute_until), "disputed": r.disputed, "dispute_reason": r.dispute_reason,
            "final": r.final, "finalized_at": iso(r.finalized_at), "onchain_signature": r.onchain_signature}


def market_out(m: Market, with_story: bool = False):
    out = {"id": m.id, "story_id": m.story_id, "template": m.template, "question": m.question,
           "short_name": m.short_name, "rules_text": m.rules_text, "resolution_source": m.resolution_source,
           "close_time": iso(m.close_time), "initial_probability": m.initial_probability,
           "probability_method": m.probability_method, "status": m.status, "origin": m.origin,
           "prompt_version": m.prompt_version, "parent_market_id": m.parent_market_id,
           "required_parent_outcome": m.required_parent_outcome, "onchain_pubkey": m.onchain_pubkey,
           "create_signature": m.create_signature, "last_yes_price": m.last_yes_price, "is_demo": m.is_demo,
           "group_title": m.group_title, "option_label": m.option_label, "house": m.origin == "house",
           "created_at": iso(m.created_at), "free_play": (m.resolution_source or "").startswith(("wiki:", "wikirace:")),
           "cheat_usd": m.cheat_usd, "cheat_label": m.cheat_label or "", "recipe_hash": m.recipe_hash or "",
           "seal_sig": m.seal_sig or None,
           "claim_source": source_out(m.claim_source), "resolution": resolution_out(m.resolution)}
    if with_story:
        out["story"] = {"id": m.story.id, "title": m.story.title, "category": m.story.category, "stage": m.story.stage,
                        "image_url": m.story.image_url}
    return out


def story_out(s: Story, full: bool = False):
    outlets = sorted({a.outlet for a in s.articles})
    out = {"id": s.id, "title": s.title, "category": s.category, "stage": s.stage, "status": s.status,
           "is_demo": s.is_demo, "image_url": s.image_url, "summary": next((a.summary for a in s.articles if a.summary), "")[:280],
           "created_at": iso(s.created_at), "updated_at": iso(s.updated_at),
           "article_count": len(s.articles), "outlets": outlets, "first_source": source_out(s.first_source),
           "markets": [market_out(m) for m in s.markets if m.status not in ("draft", "rejected", "voided")]}
    if full:
        out["articles"] = [{"id": a.id, "title": a.title, "url": a.url, "outlet": a.outlet, "summary": a.summary,
                            "image_url": a.image_url, "published_at": iso(a.published_at)} for a in s.articles]
        out["events"] = [{"kind": e.kind, "text": e.text, "url": e.url, "at": iso(e.at)} for e in s.events]
        out["ethics_flags"] = [f for f in s.ethics_flags.split(",") if f]
    return out
