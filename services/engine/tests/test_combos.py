from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import combos as C
from app.config import KEEPER_PUBKEY, USDC_MINT
from app.ingest import image_of, og_image
from app.main import app

A = {"X-Admin-Token": "dev-admin"}
K = {"X-Keeper-Token": "dev-keeper"}
W = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"


def _market(c, title, q, minutes=600, **kw):
    out = c.post("/admin/markets/manual", headers=A, json={
        "story_title": title, "question": q, "rules_text": "r", "resolution_source": "s", "minutes_open": minutes, **kw}).json()
    ms = out if isinstance(out, list) else [out]
    for m in ms:
        c.post(f"/keeper/markets/{m['id']}/created", headers=K, json={"pubkey": f"P{m['id']}", "signature": f"S{m['id']}"})
    return ms


def _tx(wallet, combo_id, amount, memo=True, err=None, block_time=None):
    raw = int(amount * 1e6)
    ix = [{"program": "spl-memo", "parsed": C.memo_for(combo_id)}] if memo else []
    return {"blockTime": block_time, "meta": {
        "err": err, "logMessages": [],
        "preTokenBalances": [{"mint": USDC_MINT, "owner": wallet, "uiTokenAmount": {"amount": str(raw + 5)}},
                             {"mint": USDC_MINT, "owner": KEEPER_PUBKEY, "uiTokenAmount": {"amount": "0"}}],
        "postTokenBalances": [{"mint": USDC_MINT, "owner": wallet, "uiTokenAmount": {"amount": "5"}},
                              {"mint": USDC_MINT, "owner": KEEPER_PUBKEY, "uiTokenAmount": {"amount": str(raw)}}]},
        "transaction": {"message": {"accountKeys": [{"pubkey": wallet, "signer": True}], "instructions": ix}}}


def test_multi_option_question_creates_one_market_per_option(db):
    with TestClient(app) as c:
        ms = _market(c, "Election night", "Who wins the most seats?", category="politics",
                     options=[{"label": "Labour", "probability": 0.5}, {"label": "Reform", "probability": 0.3},
                              {"label": "Conservative", "probability": 0.2}])
        assert [m["option_label"] for m in ms] == ["Labour", "Reform", "Conservative"]
        assert {m["group_title"] for m in ms} == {"Who wins the most seats?"}
        assert round(sum(m["initial_probability"] for m in ms), 6) == 1
        # one option resolving Yes resolves the others No
        c.post(f"/admin/markets/{ms[1]['id']}/propose", headers=A, json={"outcome": "yes", "evidence_urls": ["u"]})
        story = c.get(f"/stories/{ms[0]['story_id']}").json()
        outcomes = {m["option_label"]: m["resolution"]["outcome"] for m in story["markets"]}
        assert outcomes == {"Labour": "no", "Reform": "yes", "Conservative": "no"}


def test_quote_rules(db):
    with TestClient(app) as c:
        a = _market(c, "Story A", "Will A happen?")[0]
        b = _market(c, "Story B", "Will B happen?")[0]
        legs = [{"market_id": a["id"], "side": "yes"}, {"market_id": b["id"], "side": "no"}]
        q = c.post("/combos/quote", json={"wallet": W, "stake": 10, "legs": legs}).json()
        assert q["status"] == "quoted" and q["odds"] == round(2 * 2 * 0.95, 2) and q["potential_payout"] == 38.0
        assert q["memo"] == f"wip-combo:{q['id']}"
        one = c.post("/combos/quote", json={"wallet": W, "stake": 10, "legs": legs[:1]}).json()
        assert one["odds"] == 1.9 and len(one["legs"]) == 1     # a single pick is a one-leg bet
        big = c.post("/combos/quote", json={"wallet": W, "stake": 900, "legs": legs})
        assert big.status_code == 400 and "Max payout" in big.json()["detail"]


def test_payment_check():
    C.check_payment(_tx(W, 7, 10), W, 7, 10)
    with pytest.raises(C.ComboError, match="memo"):
        C.check_payment(_tx(W, 7, 10, memo=False), W, 7, 10)
    with pytest.raises(C.ComboError, match="moved"):
        C.check_payment(_tx(W, 7, 4), W, 7, 10)
    with pytest.raises(C.ComboError, match="failed"):
        C.check_payment(_tx(W, 7, 10, err={"x": 1}), W, 7, 10)
    with pytest.raises(C.ComboError, match="signed"):
        C.check_payment(_tx(W, 7, 10), "11111111111111111111111111111111", 7, 10)


def test_combo_settles_and_queues_payout(db):
    with TestClient(app) as c:
        a = _market(c, "Story A", "Will A happen?")[0]
        b = _market(c, "Story B", "Will B happen?")[0]
        q = c.post("/combos/quote", json={"wallet": W, "stake": 10, "legs": [
            {"market_id": a["id"], "side": "yes"}, {"market_id": b["id"], "side": "yes"}]}).json()
        combo = db.get(C.Combo, q["id"])
        C.confirm_payment(db, combo, "sig" * 30, tx=_tx(W, q["id"], 10))
        assert combo.status == "open"
        with pytest.raises(C.ComboError, match="already"):
            C.confirm_payment(db, combo, "other" * 20, tx=_tx(W, q["id"], 10))
        for m in (a, b):
            c.post(f"/admin/markets/{m['id']}/propose", headers=A, json={"outcome": "yes", "evidence_urls": ["u"]})
            c.post(f"/admin/markets/{m['id']}/finalize", headers=A, json={})
        db.expire_all()
        assert C.settle(db)["won"] == 1
        todo = c.get("/keeper/combos-to-pay", headers=K).json()
        assert todo == [{"id": q["id"], "wallet": W, "amount": 38.0, "result": "won", "memo": f"wip-payout:{q['id']}"}]
        assert c.post(f"/keeper/combos/{q['id']}/paying", headers=K).status_code == 200
        assert c.post(f"/keeper/combos/{q['id']}/paying", headers=K).status_code == 409   # never twice
        c.post(f"/keeper/combos/{q['id']}/paid", headers=K, json={"signature": "PAYSIG"})
        wins = c.get("/wins").json()
        assert wins[0]["payout"] == 38.0 and wins[0]["wallet"].startswith("9xQe")
        mine = c.get("/combos", params={"wallet": W}).json()
        assert mine[0]["result"] == "won" and mine[0]["legs"][0]["result"] == "won"


def test_combo_loses_on_first_losing_leg(db):
    with TestClient(app) as c:
        a = _market(c, "Story A", "Will A happen?")[0]
        b = _market(c, "Story B", "Will B happen?")[0]
        q = c.post("/combos/quote", json={"wallet": W, "stake": 5, "legs": [
            {"market_id": a["id"], "side": "yes"}, {"market_id": b["id"], "side": "yes"}]}).json()
        C.confirm_payment(db, db.get(C.Combo, q["id"]), "s" * 88, tx=_tx(W, q["id"], 5))
        c.post(f"/admin/markets/{a['id']}/propose", headers=A, json={"outcome": "no", "evidence_urls": ["u"]})
        c.post(f"/admin/markets/{a['id']}/finalize", headers=A, json={})
        db.expire_all()
        assert C.settle(db)["lost"] == 1
        assert c.get("/keeper/combos-to-pay", headers=K).json() == []


def test_images_from_feed_entries():
    e = SimpleNamespace(media_content=[{"url": "https://img.example/a.jpg", "medium": "image", "width": "1200"}],
                        media_thumbnail=[{"url": "https://img.example/t.jpg"}], links=[], summary="")
    assert image_of(e) == "https://img.example/a.jpg"
    e2 = SimpleNamespace(summary='<p><img src="https://cdn.example/x.png" /></p>', links=[])
    assert image_of(e2) == "https://cdn.example/x.png"
    assert og_image('<meta property="og:image" content="https://cdn.example/og.jpg">') == "https://cdn.example/og.jpg"
    assert image_of(SimpleNamespace(summary='<img src="https://cdn.example/logo.svg">', links=[])) == ""
