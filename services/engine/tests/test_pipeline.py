from datetime import timedelta

from app.cluster import assign_articles
from app.db import Market, Source, utcnow
from app.drafting import run_drafting
from app.ingest import store_articles
from app.resolver import dispute, finalize, propose


def art(url, title, outlet, cat="tech"):
    return {"url": url, "title": title, "summary": "", "published_at": utcnow(), "outlet": outlet,
            "category_hint": cat}


def test_cluster_groups_same_event(db):
    store_articles(db, [
        art("https://a.com/1", "OpenAI reportedly in talks to acquire Cursor maker Anysphere", "a.com"),
        art("https://b.com/1", "OpenAI in talks to acquire Anysphere, maker of Cursor", "b.com"),
        art("https://c.com/1", "Nvidia earnings beat expectations on data center demand", "c.com"),
    ])
    stories = assign_articles(db)
    assert len(stories) == 2
    big = max(stories, key=lambda s: len(s.articles))
    assert len(big.articles) == 2


def test_harmful_story_is_blocked(db):
    store_articles(db, [art("https://a.com/x", "Two killed in stadium crush", "a.com", "sports")])
    (s,) = assign_articles(db)
    assert s.status == "blocked"


def test_heuristic_drafts_confirmation_for_rumour(db):
    store_articles(db, [art("https://a.com/2", "Apple reportedly considering bid for Formula 1 US rights", "a.com")])
    stories = assign_articles(db)
    assert run_drafting(db, stories) == 1
    m = db.query(Market).one()
    assert m.template == "CONFIRMATION" and m.status == "draft" and m.origin == "heuristic"
    assert len(m.short_name.encode()) <= 64


def _live_market(db, **kw):
    store_articles(db, [art("https://a.com/3", "Stripe reportedly plans IPO", "leaky.com", "business")])
    (s,) = assign_articles(db)
    m = Market(story_id=s.id, template="CONFIRMATION", question="Will Stripe confirm an IPO filing by 31 Dec?",
               short_name="Stripe IPO?", rules_text="r", resolution_source="SEC EDGAR",
               close_time=utcnow() - timedelta(minutes=1), status="live", claim_source_id=s.first_source_id, **kw)
    db.add(m)
    db.commit()
    return m


def test_resolution_scores_source_and_unlocks_follow_up(db):
    parent = _live_market(db)
    child = Market(story_id=parent.story_id, template="BINARY_DEADLINE", question="Will Stripe list by June?",
                   short_name="Stripe lists?", rules_text="r", resolution_source="NYSE",
                   close_time=utcnow() + timedelta(days=30), status="locked", parent_market_id=parent.id,
                   required_parent_outcome="yes")
    db.add(child)
    db.commit()
    propose(db, parent, "yes", 0.95, ["https://sec.gov/x"], "filed", "admin")
    finalize(db, parent)
    src = db.query(Source).filter_by(handle="leaky.com").one()
    assert (src.calls, src.correct) == (1, 1)
    assert src.score > 0.5
    db.refresh(child)
    assert child.status == "approved"


def test_dispute_blocks_auto_finalize(db):
    from app.resolver import run_resolution_cycle
    m = _live_market(db)
    r = propose(db, m, "no", 0.9, [], "no filing", "admin")
    dispute(db, m, "There is an S-1 filing on EDGAR from yesterday")
    r.dispute_until = utcnow() - timedelta(seconds=1)
    db.commit()
    assert run_resolution_cycle(db)["finalized"] == 0
    assert not r.final
