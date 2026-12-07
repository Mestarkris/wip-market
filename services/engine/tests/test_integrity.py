"""Cost to cheat, sealed recipes, multi-source settlement, free play, live crypto odds and per-question limits."""
import hashlib
from datetime import date, timedelta

from fastapi.testclient import TestClient

from app import house, integrity, oracle
from app.db import Combo, ComboLeg, Market, Story, utcnow
from app.main import app
from tests.test_extras import WALLET, sig

K = {"X-Keeper-Token": "dev-keeper"}


def _group(db, specs, title="Q", hours=6, template="X", category="business"):
    st = Story(title=f"Story {title}", category=category)
    db.add(st)
    db.flush()
    ms = [Market(story_id=st.id, template=template, question=f"{title} ({lbl})", short_name=lbl, rules_text="rules",
                 resolution_source=spec, close_time=utcnow() + timedelta(hours=hours), initial_probability=p,
                 status="live", origin="house", group_title=title, option_label=lbl) for lbl, spec, p in specs]
    db.add_all(ms)
    db.commit()
    return ms


def test_consensus_needs_two_agreeing_sources():
    assert oracle.consensus({"a": 100.0, "b": 100.2, "c": 100.1}, []).value == 100.1
    assert oracle.consensus({"a": 100.0, "b": None}, []).status == "waiting"
    bad = oracle.consensus({"a": 100.0, "b": 103.0}, [])
    assert bad.status == "disagree" and bad.value is None


def test_wikipedia_is_free_play_and_takes_no_money(db):
    ms = _group(db, [("A", "wiki:2026-12-08:Nvidia#0-999", 0.5), ("B", "wiki:2026-12-08:Nvidia#1000-99999", 0.5)])
    assert integrity.stamp(ms) and ms[0].cheat_usd == 0.0 and integrity.is_free_play(ms[0])
    db.commit()
    with TestClient(app) as c:
        r = c.post("/combos/quote", json={"wallet": WALLET, "stake": 5, "legs": [{"market_id": ms[0].id, "side": "yes"}]})
        assert r.status_code == 400 and "free play" in r.json()["detail"]
        msg = c.get(f"/play/message?market_id={ms[1].id}").json()["message"]
        me = c.post("/play/pick", json={"wallet": WALLET, "market_id": ms[1].id, "signature": sig(msg)}).json()
        assert me["free_play_ids"] == [ms[1].id]
        again = c.post("/play/pick", json={"wallet": WALLET, "market_id": ms[0].id, "signature": sig(f"WIP MARKET free play #{ms[0].id}")})
        assert again.status_code == 400 and "already" in again.json()["detail"]      # one pick per question
        assert c.get(f"/markets/{ms[0].id}").json()["free_play"] is True


def test_cheap_to_cheat_questions_never_open(db, monkeypatch):
    ms = _group(db, [("Below", "coin:dogecoin:0-0.1", 0.3), ("Mid", "coin:dogecoin:0.1-0.2", 0.4)])
    monkeypatch.setattr(oracle, "push_cost", lambda coin, move: 50_000.0)          # 200x the max payout: too cheap
    assert not integrity.stamp(ms)
    monkeypatch.setattr(oracle, "push_cost", lambda coin, move: 40_000_000.0)
    assert integrity.stamp(ms) and "two exchanges" in ms[0].cheat_label


def test_recipe_hash_is_reproducible_and_sealed_by_the_keeper(db):
    ms = _group(db, [("Over", "goals:soccer/eng.1:1:20261208:over:2.5", 0.5), ("Under", "goals:soccer/eng.1:1:20261208:under:2.5", 0.5)])
    integrity.stamp(ms)
    db.commit()
    assert ms[0].recipe_hash == hashlib.sha256(integrity.recipe(ms).encode()).hexdigest()
    with TestClient(app) as c:
        todo = c.get("/keeper/to-seal", headers=K).json()
        assert todo["memo"] == f"wip-seal:v1 #{ms[0].id}={ms[0].recipe_hash}" and sorted(todo["market_ids"]) == [m.id for m in ms]
        c.post("/keeper/sealed", headers=K, json={"market_ids": todo["market_ids"], "signature": "SIG"})
        assert c.get("/keeper/to-seal", headers=K).json()["memo"] == ""
        q = c.get(f"/questions/{ms[0].id}").json()["integrity"]
        assert q["matches"] and q["seal_sig"] == "SIG" and hashlib.sha256(q["recipe"].encode()).hexdigest() == q["recipe_hash"]
    ms[0].rules_text = "changed after opening"
    assert integrity.recipe_hash(ms) != ms[0].recipe_hash                         # any edit breaks the seal


def test_crypto_odds_follow_the_live_price_and_pause_when_stale(db, monkeypatch):
    ms = _group(db, [("Higher", "flash:bitcoin:20261207T0015:100.00000000:up", 0.5),
                     ("Lower", "flash:bitcoin:20261207T0015:100.00000000:down", 0.5)], hours=0.2, template="FLASH")
    monkeypatch.setattr(oracle, "crypto_now", lambda coin, max_age=15: (oracle.Reading(100.2), 0.0))
    up = integrity.live_yes(ms[0])
    assert up > 0.7                                         # already 0.2% above the start with 12 minutes left
    with TestClient(app) as c:
        q = c.post("/combos/quote", json={"wallet": WALLET, "stake": 2, "legs": [{"market_id": ms[0].id, "side": "yes"}]}).json()
        assert q["odds"] < 1.3                                # no free money for betting on a move that already happened
        monkeypatch.setattr(oracle, "crypto_now", lambda coin, max_age=15: (oracle.Reading(100.2), 120.0))
        r = c.post("/combos/quote", json={"wallet": WALLET, "stake": 2, "legs": [{"market_id": ms[1].id, "side": "yes"}]})
        assert r.status_code == 400 and "refreshing" in r.json()["detail"]


def test_one_question_has_a_house_limit_across_wallets(db):
    ms = _group(db, [("Home", "game:x:1:20261208:home", 0.5), ("Away", "game:x:1:20261208:away", 0.5)], category="sports")
    for i in range(4):
        c0 = Combo(wallet=f"W{i}", stake=100, odds=2.5, potential_payout=250.0, status="open", expires_at=utcnow())
        c0.legs = [ComboLeg(market_id=ms[i % 2].id, side="yes", price=0.5, odds=2.0)]
        db.add(c0)
    db.commit()
    with TestClient(app) as c:
        r = c.post("/combos/quote", json={"wallet": WALLET, "stake": 10, "legs": [{"market_id": ms[0].id, "side": "yes"}]})
        assert r.status_code == 400 and "enough" in r.json()["detail"]


def test_settlement_voids_when_sources_disagree(db, monkeypatch):
    ms = _group(db, [("Mid", "stock:NVDA:2026-12-04:130-140", 0.46)], hours=-48)
    monkeypatch.setattr(oracle, "stock_close", lambda t, d: oracle.Reading(None, {"Yahoo": 138.8, "Nasdaq": 120.0}, status="disagree"))
    assert house.outcome(ms[0]) == "void"
    monkeypatch.setattr(oracle, "stock_close", lambda t, d: oracle.Reading(138.81, {"Yahoo": 138.81, "Nasdaq": 138.81}))
    assert house.outcome(ms[0])[0] == "yes"


def test_weather_and_currency_settle_from_official_numbers(db, monkeypatch):
    d = utcnow().date() - timedelta(days=1)
    w = _group(db, [("Cold", f"weather:51.51:-0.13:{d}:-99~-2.5", 0.2), ("Mild", f"weather:51.51:-0.13:{d}:-2.5~0.5", 0.6)], hours=-30)
    monkeypatch.setattr(oracle, "observed_high", lambda lat, lon, day: oracle.Reading(-1.0, {"Open-Meteo": -1.0}))
    assert house.outcome(w[0])[0] == "no" and house.outcome(w[1])[0] == "yes"      # negative bands parse
    fx = _group(db, [("Mid", f"fx:GBP:{date(2026, 12, 4)}:0.83-0.84", 0.56)], hours=-80)
    monkeypatch.setattr(oracle, "fx_rate", lambda cur, day: oracle.Reading(0.83413, {"ECB": 0.83413, "Frankfurter": 0.83413}))
    assert house.outcome(fx[0])[0] == "yes"
