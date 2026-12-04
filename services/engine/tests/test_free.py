"""The free paths: rules drafter, CoinGecko price markets, and the OpenAI-compatible backend."""
from datetime import timedelta

from app import llm, prices, resolver
from app.cluster import assign_articles
from app.db import Market, utcnow
from app.drafting import clean_headline, intent_question, run_drafting
from app.ingest import store_articles
from app.schemas import ResolutionOut


def art(url, title, outlet, cat="tech"):
    return {"url": url, "title": title, "summary": "", "published_at": utcnow(), "outlet": outlet,
            "category_hint": cat}


def test_clean_headline_strips_outlet_and_prefix():
    assert clean_headline("Exclusive: Apple to buy Perplexity - Reuters") == "Apple to buy Perplexity"


def test_intent_question():
    d = utcnow().replace(year=2027, month=1, day=3)
    assert intent_question("Apple to buy Perplexity", d) == "Will Apple buy Perplexity by 3 Jan 2027?"
    assert intent_question("Metaplanet opens door to sell 15% of holdings", d) is None   # verb in subject
    assert intent_question("Why Nvidia could fall", d) is None


def test_opinion_headline_gets_no_market(db):
    store_articles(db, [art("https://a.com/o", "This fund manager says these two stocks could be the real AI play",
                            "a.com")])
    assert run_drafting(db, assign_articles(db)) == 0


def test_two_source_rumour_gets_confirmation_and_follow_up(db):
    store_articles(db, [
        art("https://a.com/1", "OpenAI reportedly in talks to acquire Anysphere", "a.com"),
        art("https://b.com/1", "OpenAI in talks to acquire Anysphere, sources say", "b.com"),
    ])
    assert run_drafting(db, assign_articles(db)) == 2
    conf, follow = db.query(Market).order_by(Market.id).all()
    assert conf.template == "CONFIRMATION"
    assert follow.template == "BINARY_DEADLINE" and follow.question.startswith("Will OpenAI acquire Anysphere by")
    assert follow.parent_market_id == conf.id and follow.required_parent_outcome == "yes"


def test_price_market_drafted_once_and_resolved_without_a_model(db, monkeypatch):
    monkeypatch.setattr(prices, "spot_usd", lambda coin, max_age=120: 97_312.0)
    store_articles(db, [
        art("https://a.com/b", "Bitcoin slides as ETF outflows grow", "a.com", "crypto"),
        art("https://b.com/b", "Bitcoin falls on ETF outflows", "b.com", "crypto"),
        art("https://c.com/e", "Ether ETF inflows lift Bitcoin sentiment", "c.com", "crypto"),
    ])
    run_drafting(db, assign_articles(db))
    price_markets = db.query(Market).filter(Market.template == "PRICE_THRESHOLD").all()
    assert len(price_markets) == 1     # deduplicated across stories
    m = price_markets[0]
    assert prices.parse_spec(m.resolution_source) == ("bitcoin", ">=", 103_000.0)

    m.status, m.close_time = "live", utcnow() - timedelta(minutes=1)
    db.commit()
    monkeypatch.setattr(prices, "spot_usd", lambda coin, max_age=120: 104_000.0)
    assert resolver.run_resolution_cycle(db)["proposed"] == 1
    assert m.resolution.outcome == "yes" and m.resolution.proposer == "price-resolver"


def test_openai_backend_repairs_invalid_json(monkeypatch):
    replies = iter(['```json\n{"outcome": "maybe"}\n```',
                    '{"outcome": "no", "confidence": 0.9, "evidence_urls": [], "reasoning_summary": "x"}'])
    monkeypatch.setattr(llm, "_chat", lambda messages, max_tokens, json_mode: next(replies))
    out = llm._openai_parse("q", ResolutionOut, max_tokens=100)
    assert out.outcome == "no" and out.confidence == 0.9
