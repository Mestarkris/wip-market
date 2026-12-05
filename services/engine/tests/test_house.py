from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import combos as C
from app import house as H
from app import signals as S
from app.db import Article, Combo, Market, Source, Story, utcnow
from app.main import app
from app.resolver import run_resolution_cycle
from tests.test_combos import _tx

W = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"
TOMORROW = utcnow().date() + timedelta(days=1)


def _src(db, outlet):
    src = db.query(Source).filter_by(handle=outlet).first()
    if not src:
        src = Source(handle=outlet, name=outlet)
        db.add(src)
        db.flush()
    return src.id


def _story(db, title, category="politics", outlets=("bbc.co.uk",)):
    now = utcnow()
    s = Story(title=title, category=category, updated_at=now)
    db.add(s)
    db.flush()
    for i, o in enumerate(outlets):
        db.add(Article(url=f"https://{o}/a{s.id}-{i}", title=title, summary="", outlet=o, story_id=s.id,
                       source_id=_src(db, o), published_at=now - timedelta(hours=1)))
    db.commit()
    return s


@pytest.fixture()
def world(monkeypatch):
    """Fake free data: two people on Wikipedia, one upcoming game with a bookmaker line."""
    views = {"Keir Starmer": [3000, 3200, 2900, 3100, 3300, 3000, 3400], "Kemi Badenoch": [1200, 1100, 1300, 1250, 1000, 1150, 1200]}
    published: dict[tuple[str, date], int] = {}
    monkeypatch.setattr(S, "entities", lambda title, **kw: [p for p in views if p.split()[-1] in title])
    monkeypatch.setattr(S, "daily_views", lambda page, days=14, end=None: {
        TOMORROW - timedelta(days=7 - i): v for i, v in enumerate(views.get(page, []))})
    monkeypatch.setattr(S, "views_on", lambda page, day: published.get((page, day)))
    game = {"league": "soccer/eng.1", "id": "401", "at": utcnow() + timedelta(days=1), "league_name": "English Premier League",
            "home": "Everton", "away": "Fulham", "home_short": "Everton", "away_short": "Fulham", "p": (0.426, 0.294, 0.333), "total": 2.5, "p_over": 0.48}
    monkeypatch.setattr(S, "find_fixture", lambda names, **kw: (game, "Everton") if "Everton" in names else None)
    results: dict[str, dict] = {}
    monkeypatch.setattr(S, "game_result", lambda league, event_id, day: results.get(event_id))
    return {"published": published, "results": results, "game": game}


def test_questions_use_the_story_own_names_and_numbers(db, world):
    s = _story(db, "Starmer and Badenoch clash over the budget")
    ms, subject = H.open_for(s)
    groups = {}
    for m in ms:
        groups.setdefault(m.group_title, []).append(m)
    titles = list(groups)
    assert len(titles) == 2 and subject[0] == "Keir Starmer"
    race, bands = groups[titles[0]], groups[titles[1]]
    assert [m.option_label for m in race] == ["Keir Starmer", "Kemi Badenoch"]
    assert race[0].initial_probability > race[1].initial_probability          # Starmer has more readers
    assert titles[1].startswith("Keir Starmer: Wikipedia readers") and all(len(t) <= 40 for t in titles)
    assert [m.option_label for m in bands] == ["Under 2.4k", "2.4k–4.2k", "Over 4.2k"]
    for g in groups.values():
        assert abs(sum(m.initial_probability for m in g) - 1) < 0.01


def test_sports_story_gets_the_real_game_and_line(db, world):
    s = _story(db, "Everton boss demands a reaction", category="sports")
    ms, _ = H.open_for(s)
    match = [m for m in ms if m.template == "MATCH"]
    total = [m for m in ms if m.template == "TOTAL"]
    assert [m.option_label for m in match] == ["Everton", "Draw", "Fulham"]
    assert [m.option_label for m in total] == ["Over 2.5", "Under 2.5"]
    assert round(sum(m.initial_probability for m in match), 3) == 1 and match[0].initial_probability > match[2].initial_probability


def test_house_bet_settles_from_the_final_score(db, world):
    s = _story(db, "Everton boss demands a reaction", category="sports")
    assert H.ensure_questions(db) == 1
    home = db.query(Market).filter_by(story_id=s.id, option_label="Everton").one()
    c = C.quote(db, W, 10, [(home.id, "yes")])
    p0 = home.initial_probability
    C.confirm_payment(db, c, "sig-house", _tx(W, c.id, 10))
    assert c.status == "open" and home.last_yes_price > p0               # the line moved toward the money
    for m in db.query(Market).filter_by(story_id=s.id):
        m.close_time = utcnow() - timedelta(seconds=1)
    db.commit()
    run_resolution_cycle(db)
    assert home.resolution is None                                        # game not finished: waits
    world["results"]["401"] = {"home": 2, "away": 1}
    run_resolution_cycle(db)
    got = {m.option_label: m.resolution.outcome for m in db.query(Market).filter_by(story_id=s.id)}
    assert got == {"Everton": "yes", "Draw": "no", "Fulham": "no", "Over 2.5": "yes", "Under 2.5": "no"}
    for m in db.query(Market).filter_by(story_id=s.id):
        m.resolution.dispute_until = utcnow() - timedelta(seconds=1)
    db.commit()
    run_resolution_cycle(db)
    combo = db.get(Combo, c.id)
    assert combo.result == "won" and combo.payout == combo.potential_payout
    with TestClient(app) as cl:
        assert all(m["house"] for m in cl.get(f"/stories/{s.id}").json()["markets"])


def test_postponed_game_is_void_and_wiki_waits_for_data(db, world):
    s = _story(db, "Everton boss demands a reaction", category="sports")
    p = _story(db, "Starmer and Badenoch clash over the budget")
    H.ensure_questions(db)
    for m in db.query(Market):
        m.close_time = utcnow() - timedelta(seconds=1)
    db.commit()
    world["results"]["401"] = {"void": True}
    run_resolution_cycle(db)
    assert {m.status for m in db.query(Market).filter_by(story_id=s.id)} == {"voided"}
    race = db.query(Market).filter_by(story_id=p.id, option_label="Kemi Badenoch").one()
    assert race.resolution is None
    world["published"][("Keir Starmer", TOMORROW)] = 2500
    world["published"][("Kemi Badenoch", TOMORROW)] = 2600
    run_resolution_cycle(db)
    assert race.resolution.outcome == "yes" and "Kemi Badenoch 2,600" in race.resolution.reasoning


def test_spec_ranges():
    assert H._in(5, "0-10") and not H._in(11, "0-10") and H._in(1e6, "4201-999999999")
    assert S._ml("+135") == pytest.approx(0.4255, abs=1e-3) and S._ml("-120") == pytest.approx(0.5454, abs=1e-3)
    assert S._specific("American actress (born 1965)") and not S._specific("Visual art consisting of moving images")
    assert datetime  # imported for fixtures
