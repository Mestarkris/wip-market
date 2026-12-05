from datetime import timedelta

from fastapi.testclient import TestClient

from app import combos as C
from app.db import Article, Combo, Market, Source, Story, utcnow
from app.house import ensure_questions
from app.main import app
from app.resolver import run_resolution_cycle

W = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"


def _src(db, outlet):
    src = db.query(Source).filter_by(handle=outlet).first()
    if not src:
        src = Source(handle=outlet, name=outlet)
        db.add(src)
        db.flush()
    return src.id


def _story(db, outlets, hours_ago=1):
    now = utcnow()
    s = Story(title="Parliament votes on the budget", category="politics", updated_at=now)
    db.add(s)
    db.flush()
    for i, o in enumerate(outlets):
        db.add(Article(url=f"https://{o}/a{s.id}-{i}", title=s.title, summary="", outlet=o, story_id=s.id, source_id=_src(db, o),
                       published_at=now - timedelta(hours=hours_ago)))
    db.commit()
    return s


def test_every_fresh_story_gets_house_questions(db):
    s = _story(db, ["bbc.co.uk", "npr.org"])
    assert ensure_questions(db) == 1
    assert ensure_questions(db) == 0          # not twice while open
    ms = db.query(Market).filter_by(story_id=s.id).all()
    assert len(ms) == 4 and all(m.status == "live" and m.origin == "house" and not m.onchain_pubkey for m in ms)
    binary = next(m for m in ms if m.template == "COVERAGE")
    assert binary.question.startswith("Will 3+ outlets")
    opts = [m.option_label for m in ms if m.group_title]
    assert opts == ["2–3 outlets", "4–5 outlets", "6+ outlets"]
    assert abs(sum(m.initial_probability for m in ms if m.group_title) - 1) < 1e-9
    with TestClient(app) as c:
        out = c.get(f"/stories/{s.id}").json()
        assert all(m["house"] for m in out["markets"])


def test_house_question_takes_a_single_bet_and_settles_from_outlets(db):
    s = _story(db, ["bbc.co.uk"])
    ensure_questions(db)
    binary = db.query(Market).filter_by(story_id=s.id, template="COVERAGE").one()
    p0 = binary.initial_probability
    c = C.quote(db, W, 10, [(binary.id, "yes")])
    assert c.odds == round(1 / p0 * 0.95, 2)
    c.status = "quoted"
    db.commit()
    # paid: the line moves toward the backed side
    from tests.test_combos import _tx
    C.confirm_payment(db, c, "sig-house", _tx(W, c.id, 10))
    assert c.status == "open" and binary.last_yes_price > p0
    # a second outlet picks it up before the deadline, then the deadline passes
    db.add(Article(url="https://npr.org/x", title=s.title, summary="", outlet="npr.org", story_id=s.id, source_id=_src(db, "npr.org"),
                   published_at=utcnow() - timedelta(minutes=5)))
    for m in db.query(Market).filter_by(story_id=s.id):
        m.close_time = utcnow() - timedelta(seconds=1)
    db.commit()
    run_resolution_cycle(db)
    res = {m.option_label or "binary": m.resolution.outcome for m in db.query(Market).filter_by(story_id=s.id)}
    assert res == {"binary": "yes", "1–2 outlets": "yes", "3–4 outlets": "no", "5+ outlets": "no"}
    for m in db.query(Market).filter_by(story_id=s.id):
        m.resolution.dispute_until = utcnow() - timedelta(seconds=1)
    db.commit()
    run_resolution_cycle(db)
    combo = db.get(Combo, c.id)
    assert combo.result == "won" and combo.status == "settled" and combo.payout == combo.potential_payout
