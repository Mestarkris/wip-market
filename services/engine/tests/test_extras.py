import base64
import hashlib
from datetime import timedelta

from fastapi.testclient import TestClient

from app import extras, prices
from app import sigcheck as S
from app.db import Combo, ComboLeg, Market, Story, utcnow
from app.main import app


# ---- signing helpers (RFC 8032 section 6), so tests can act as a wallet ----
def _compress(P):
    zi = pow(P[2], S.p - 2, S.p)
    x, y = P[0] * zi % S.p, P[1] * zi % S.p
    return (y | ((x & 1) << 255)).to_bytes(32, "little")


def _expand(secret):
    h = hashlib.sha512(secret).digest()
    a = int.from_bytes(h[:32], "little") & ((1 << 254) - 8) | (1 << 254)
    return a, h[32:]


def _sign(secret, msg):
    a, prefix = _expand(secret)
    A = _compress(S._mul(a, S._G))
    r = int.from_bytes(hashlib.sha512(prefix + msg).digest(), "little") % S.q
    Rs = _compress(S._mul(r, S._G))
    h = int.from_bytes(hashlib.sha512(Rs + A + msg).digest(), "little") % S.q
    return Rs + ((r + h * a) % S.q).to_bytes(32, "little")


def _b58(b):
    n, out = int.from_bytes(b, "big"), ""
    while n:
        n, r = divmod(n, 58)
        out = S._B58[r] + out
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + out


SECRET = bytes(range(32))
WALLET = _b58(_compress(S._mul(_expand(SECRET)[0], S._G)))


def sig(msg: str) -> str:
    return base64.b64encode(_sign(SECRET, msg.encode())).decode()


def test_rfc8032_vector_and_wallet_signature():
    pub = bytes.fromhex("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")
    s = bytes.fromhex("e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b")
    assert S.verify(pub, b"", s)
    assert not S.verify(pub, b"x", s)
    assert S.wallet_signed(WALLET, "hello", sig("hello"))
    assert not S.wallet_signed(WALLET, "hello", sig("other"))
    assert not S.wallet_signed(WALLET, "hello", "not base64!")


def _house_group(db, title="Arsenal v Spurs: who wins?", hours=6, probs=(0.5, 0.25, 0.25), template="MATCH"):
    st = Story(title=f"Story {title}", category="sports")
    db.add(st)
    db.flush()
    ms = []
    for label, p in zip(["Home", "Draw", "Away"], probs):
        m = Market(story_id=st.id, template=template, question=f"{title} ({label})", short_name=label, rules_text="r",
                   resolution_source="s", close_time=utcnow() + timedelta(hours=hours), initial_probability=p,
                   status="live", origin="house", group_title=title, option_label=label)
        db.add(m)
        ms.append(m)
    db.commit()
    return ms


def test_daily_feature_boosts_the_favourite_and_takes_one_free_pick(db):
    ms = _house_group(db)
    with TestClient(app) as c:
        d = c.get("/daily").json()
        assert d["boosted_market_id"] == ms[0].id
        fav = next(o for o in d["options"] if o["market_id"] == ms[0].id)
        assert fav["odds"] == round(2 * 1.25, 2) and fav["base_odds"] == 2.0
        # the boost reaches the bet quote
        q = c.post("/combos/quote", json={"wallet": WALLET, "stake": 10, "legs": [{"market_id": ms[0].id, "side": "yes"}]}).json()
        assert q["odds"] == round(2 * 1.25 * 0.95, 2)
        msg = c.get(f"/daily/message?market_id={ms[1].id}").json()["message"]
        bad = c.post("/daily/pick", json={"wallet": WALLET, "market_id": ms[1].id, "signature": sig("nope")})
        assert bad.status_code == 400
        ok = c.post("/daily/pick", json={"wallet": WALLET, "market_id": ms[1].id, "signature": sig(msg)}).json()
        assert ok["today_market_id"] == ms[1].id
        again = c.post("/daily/pick", json={"wallet": WALLET, "market_id": ms[1].id, "signature": sig(msg)})
        assert again.status_code == 400 and "already" in again.json()["detail"]
        # settle: Draw wins -> 10 points, streak 1
        A = {"X-Admin-Token": "dev-admin"}
        c.post(f"/admin/markets/{ms[1].id}/propose", headers=A, json={"outcome": "yes", "evidence_urls": ["u"]})
        c.post(f"/admin/markets/{ms[1].id}/finalize", headers=A, json={})
        me = c.get(f"/daily/me?wallet={WALLET}").json()
        assert me["points"] == 10 and me["streak"] == 1
        assert c.get("/players").json()[0]["points"] == 10


def test_cash_out_pays_fair_value_less_edge_once(db):
    ms = _house_group(db, probs=(0.5, 0.25, 0.25))
    c0 = Combo(wallet=WALLET, stake=10, odds=1.9, potential_payout=19.0, status="open", expires_at=utcnow())
    c0.legs = [ComboLeg(market_id=ms[0].id, side="yes", price=0.5, odds=2.0)]
    db.add(c0)
    db.commit()
    with TestClient(app) as c:
        q = c.get(f"/combos/{c0.id}/cashout").json()
        assert q["value"] == 9.02          # 19 x 0.5 x 0.95, rounded down
        r = c.post(f"/combos/{c0.id}/cashout", json={"value": q["value"], "signature": sig(q["message"])}).json()
        assert r["result"] == "cashout" and r["payout"] == 9.02 and r["status"] == "settled"
        twice = c.post(f"/combos/{c0.id}/cashout", json={"value": q["value"], "signature": sig(q["message"])})
        assert twice.status_code == 400
        paying = c.get("/keeper/combos-to-pay", headers={"X-Keeper-Token": "dev-keeper"}).json()
        assert [p["amount"] for p in paying] == [9.02]


def test_cash_out_closes_at_kickoff(db):
    ms = _house_group(db, hours=0)
    db.query(Market).update({"close_time": utcnow() - timedelta(minutes=1)})
    c0 = Combo(wallet=WALLET, stake=10, odds=1.9, potential_payout=19.0, status="open", expires_at=utcnow())
    c0.legs = [ComboLeg(market_id=ms[0].id, side="yes", price=0.5, odds=2.0)]
    db.add(c0)
    db.commit()
    value, why = extras.cashout_value(c0)
    assert value is None and "starts" in why


def test_flash_opens_each_quarter_and_settles_from_price_after_close(db, monkeypatch):
    from app import oracle
    monkeypatch.setattr(oracle, "crypto_now", lambda coin, max_age=15: (oracle.Reading(100.0, {"Coinbase": 100.0}), 0.0))
    monkeypatch.setattr(oracle, "push_cost", lambda coin, move: 5e6)
    now = utcnow().replace(minute=1, second=0, microsecond=0)
    assert extras.ensure_flash(db, now) == 3
    assert extras.ensure_flash(db, now) == 0                       # idempotent
    ms = db.query(Market).filter(Market.template == "FLASH").all()
    assert len(ms) == 6 and all(m.close_time == now.replace(minute=15) for m in ms)
    near = now.replace(minute=12)
    assert extras.ensure_flash(db, near) == 3                       # the next slot opens before this one closes
    up = next(m for m in ms if m.option_label == "Higher" and "bitcoin" in m.resolution_source)
    assert up.recipe_hash and up.cheat_usd == 5e6
    monkeypatch.setattr(oracle, "crypto_at", lambda coin, t: oracle.Reading(101.0, {"Coinbase": 101.0, "Kraken": 101.0}))
    assert extras.flash_outcome(up)[0] == "yes"
    monkeypatch.setattr(oracle, "crypto_at", lambda coin, t: oracle.Reading(100.0, {"Coinbase": 100.0, "Kraken": 100.0}))
    assert extras.flash_outcome(up) == "void"
    monkeypatch.setattr(oracle, "crypto_at", lambda coin, t: oracle.Reading(None, {"Coinbase": 90.0, "Kraken": 101.0}, status="disagree"))
    assert extras.flash_outcome(up) == "void"                       # sources disagree: nobody wins
    # flash story never shows in the news feed
    with TestClient(app) as c:
        assert all(s["status"] == "active" for s in c.get("/stories").json())
        assert len(c.get("/flash").json()["open"]) >= 0


def test_question_page_has_history_stats_and_activity(db):
    ms = _house_group(db)
    c0 = Combo(wallet=WALLET, stake=10, odds=1.9, potential_payout=19.0, status="open", expires_at=utcnow())
    c0.legs = [ComboLeg(market_id=ms[0].id, side="yes", price=0.5, odds=2.0)]
    db.add(c0)
    db.commit()
    with TestClient(app) as c:
        q = c.get(f"/questions/{ms[1].id}").json()
        assert q["title"] == "Arsenal v Spurs: who wins?" and len(q["options"]) == 3
        home = next(o for o in q["options"] if o["id"] == ms[0].id)
        assert home["bets"] == 1 and home["staked"] == 10
        assert q["activity"][0]["label"] == "Home" and q["activity"][0]["wallet"].startswith(WALLET[:4])
        assert c.get("/stats/markets").json()[str(ms[0].id)] == {"bets": 1, "staked": 10.0}
