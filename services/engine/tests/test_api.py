from fastapi.testclient import TestClient

from app.main import app

A = {"X-Admin-Token": "dev-admin"}
K = {"X-Keeper-Token": "dev-keeper"}


def test_manual_market_full_lifecycle(db):
    with TestClient(app) as c:
        assert c.get("/admin/drafts").status_code == 401
        m = c.post("/admin/markets/manual", headers=A, json={
            "story_title": "DEMO: Rumour that Acme will list on Coinbase",
            "question": "Will Coinbase officially confirm an ACME listing by tonight?",
            "rules_text": "YES if Coinbase posts an official listing announcement.",
            "resolution_source": "Coinbase official X account / blog", "minutes_open": 15,
            "follow_up_question": "Will ACME trade above $1 on Coinbase within 24h of listing?"}).json()
        assert m["status"] == "approved"
        todo = c.get("/keeper/to-create", headers=K).json()
        assert [t["id"] for t in todo] == [m["id"]]
        c.post(f"/keeper/markets/{m['id']}/created", headers=K, json={"pubkey": "P1", "signature": "S1"})
        c.post("/keeper/snapshots", headers=K, json=[{"market_id": m["id"], "yes_price": 0.7}])
        live = c.get("/markets").json()
        assert live[0]["onchain_pubkey"] == "P1" and live[0]["last_yes_price"] == 0.7
        c.post(f"/admin/markets/{m['id']}/propose", headers=A, json={"outcome": "yes", "evidence_urls": ["u"]})
        c.post(f"/admin/markets/{m['id']}/finalize", headers=A, json={})
        assert [t["id"] for t in c.get("/keeper/to-resolve", headers=K).json()] == [m["id"]]
        # follow-up unlocked and queued for creation
        assert len(c.get("/keeper/to-create", headers=K).json()) == 1
        story = c.get(f"/stories/{m['story_id']}").json()
        kinds = [e["kind"] for e in story["events"]]
        assert {"market", "proposed", "resolved", "unlocked"} <= set(kinds)
        board = c.get("/sources/leaderboard").json()
        assert board[0]["handle"] == "demo.wip" and board[0]["correct"] == 1
