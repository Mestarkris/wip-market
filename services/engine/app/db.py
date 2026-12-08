"""Off-chain store: news, stories, market drafts, resolutions, price history.

Money, positions and prices live on-chain in pm-AMM; this DB links news to those markets.
"""
from datetime import datetime, timezone

from sqlalchemy import (Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, create_engine)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

from .config import DATABASE_URL


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class Source(Base):
    """An outlet or account that reports claims. Reliability = Laplace-smoothed hit rate."""
    __tablename__ = "sources"
    id: Mapped[int] = mapped_column(primary_key=True)
    handle: Mapped[str] = mapped_column(String(200), unique=True)   # e.g. "coindesk.com"
    name: Mapped[str] = mapped_column(String(200))
    calls: Mapped[int] = mapped_column(Integer, default=0)
    correct: Mapped[int] = mapped_column(Integer, default=0)

    @property
    def score(self) -> float:
        return (self.correct + 1) / (self.calls + 2)


class Story(Base):
    __tablename__ = "stories"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(400))
    category: Mapped[str] = mapped_column(String(40), default="other")
    stage: Mapped[str] = mapped_column(String(20), default="RUMOUR")  # RUMOUR|CONFIRMED|DEVELOPING|RESOLVED
    status: Mapped[str] = mapped_column(String(20), default="active")
    first_source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id"), nullable=True)
    analyzed_article_count: Mapped[int] = mapped_column(Integer, default=0)
    ethics_flags: Mapped[str] = mapped_column(Text, default="")
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    image_url: Mapped[str] = mapped_column(String(1000), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    articles: Mapped[list["Article"]] = relationship(back_populates="story", order_by="Article.published_at")
    events: Mapped[list["StoryEvent"]] = relationship(back_populates="story", order_by="StoryEvent.at")
    markets: Mapped[list["Market"]] = relationship(back_populates="story")
    first_source: Mapped[Source | None] = relationship()


class Article(Base):
    __tablename__ = "articles"
    id: Mapped[int] = mapped_column(primary_key=True)
    url: Mapped[str] = mapped_column(String(1000), unique=True)
    title: Mapped[str] = mapped_column(String(500))
    summary: Mapped[str] = mapped_column(Text, default="")
    outlet: Mapped[str] = mapped_column(String(200))
    category_hint: Mapped[str] = mapped_column(String(40), default="other")
    image_url: Mapped[str] = mapped_column(String(1000), default="")
    published_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    source_id: Mapped[int] = mapped_column(ForeignKey("sources.id"))
    story_id: Mapped[int | None] = mapped_column(ForeignKey("stories.id"), nullable=True)
    story: Mapped[Story | None] = relationship(back_populates="articles")
    source: Mapped[Source] = relationship()


class StoryEvent(Base):
    """Timeline entry on a storyline: new article, stage change, market opened/resolved."""
    __tablename__ = "story_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    story_id: Mapped[int] = mapped_column(ForeignKey("stories.id"))
    kind: Mapped[str] = mapped_column(String(30))
    text: Mapped[str] = mapped_column(Text)
    url: Mapped[str] = mapped_column(String(1000), default="")
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    story: Mapped[Story] = relationship(back_populates="events")


class Market(Base):
    """A market draft and, once approved and created by the keeper, its on-chain pm-AMM market."""
    __tablename__ = "markets"
    id: Mapped[int] = mapped_column(primary_key=True)
    story_id: Mapped[int] = mapped_column(ForeignKey("stories.id"))
    template: Mapped[str] = mapped_column(String(30))          # BINARY_DEADLINE|CONFIRMATION|CONDITIONAL|PRICE_THRESHOLD
    question: Mapped[str] = mapped_column(String(300))
    short_name: Mapped[str] = mapped_column(String(64))         # on-chain name (<= 64 bytes)
    rules_text: Mapped[str] = mapped_column(Text)
    resolution_source: Mapped[str] = mapped_column(String(300))
    close_time: Mapped[datetime] = mapped_column(DateTime)
    initial_probability: Mapped[float] = mapped_column(Float, default=0.5)
    probability_method: Mapped[str] = mapped_column(String(40), default="model_estimate")
    # draft -> approved -> live -> proposed -> final ; plus rejected, locked (waiting on parent), voided
    status: Mapped[str] = mapped_column(String(20), default="draft")
    origin: Mapped[str] = mapped_column(String(20), default="claude")   # claude|heuristic|manual|demo
    prompt_version: Mapped[str] = mapped_column(String(40), default="")
    claim_source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id"), nullable=True)
    parent_market_id: Mapped[int | None] = mapped_column(ForeignKey("markets.id"), nullable=True)
    required_parent_outcome: Mapped[str | None] = mapped_column(String(3), nullable=True)  # "yes"|"no"
    onchain_pubkey: Mapped[str | None] = mapped_column(String(64), nullable=True)
    create_signature: Mapped[str | None] = mapped_column(String(128), nullable=True)
    last_yes_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    # multi-option questions: each option is its own binary market sharing a group title
    group_title: Mapped[str | None] = mapped_column(String(300), nullable=True)
    option_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # integrity: what it would cost to cheat this question, and the hash of its settlement recipe sealed on Solana
    cheat_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    cheat_label: Mapped[str] = mapped_column(String(200), default="")
    recipe_hash: Mapped[str] = mapped_column(String(64), default="")
    seal_sig: Mapped[str] = mapped_column(String(120), default="")
    sealed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    story: Mapped[Story] = relationship(back_populates="markets")
    claim_source: Mapped[Source | None] = relationship()
    resolution: Mapped["Resolution | None"] = relationship(back_populates="market", uselist=False)


class Resolution(Base):
    """Optimistic resolution: proposed with evidence, disputable until dispute_until, then final."""
    __tablename__ = "resolutions"
    id: Mapped[int] = mapped_column(primary_key=True)
    market_id: Mapped[int] = mapped_column(ForeignKey("markets.id"), unique=True)
    outcome: Mapped[str] = mapped_column(String(3))            # yes|no
    confidence: Mapped[float] = mapped_column(Float)
    evidence_urls: Mapped[str] = mapped_column(Text, default="")  # newline-separated
    reasoning: Mapped[str] = mapped_column(Text, default="")
    proposer: Mapped[str] = mapped_column(String(40), default="resolver")
    proposed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    dispute_until: Mapped[datetime] = mapped_column(DateTime)
    disputed: Mapped[bool] = mapped_column(Boolean, default=False)
    dispute_reason: Mapped[str] = mapped_column(Text, default="")
    final: Mapped[bool] = mapped_column(Boolean, default=False)
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    onchain_signature: Mapped[str | None] = mapped_column(String(128), nullable=True)
    market: Mapped[Market] = relationship(back_populates="resolution")


class PriceSnapshot(Base):
    __tablename__ = "price_snapshots"
    id: Mapped[int] = mapped_column(primary_key=True)
    market_id: Mapped[int] = mapped_column(ForeignKey("markets.id"), index=True)
    yes_price: Mapped[float] = mapped_column(Float)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Combo(Base):
    """A house-backed combo: stake paid to the keeper in test USDC at fixed odds, paid out by the keeper.

    status: quoted -> open (payment verified on-chain) -> settled -> paying -> paid
    result: pending | won | lost | void (every leg voided) | refund (payment landed after the quote expired)
    """
    __tablename__ = "combos"
    id: Mapped[int] = mapped_column(primary_key=True)
    wallet: Mapped[str] = mapped_column(String(64), index=True)
    stake: Mapped[float] = mapped_column(Float)
    odds: Mapped[float] = mapped_column(Float)
    potential_payout: Mapped[float] = mapped_column(Float)
    payout: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="quoted")
    result: Mapped[str] = mapped_column(String(10), default="pending")
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    deposit_sig: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    payout_sig: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    settled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    legs: Mapped[list["ComboLeg"]] = relationship(back_populates="combo", cascade="all, delete-orphan")


class ComboLeg(Base):
    __tablename__ = "combo_legs"
    id: Mapped[int] = mapped_column(primary_key=True)
    combo_id: Mapped[int] = mapped_column(ForeignKey("combos.id"), index=True)
    market_id: Mapped[int] = mapped_column(ForeignKey("markets.id"))
    side: Mapped[str] = mapped_column(String(3))                # yes|no
    price: Mapped[float] = mapped_column(Float)                 # price of this side when quoted
    odds: Mapped[float] = mapped_column(Float)                  # 1 / price
    result: Mapped[str] = mapped_column(String(8), default="pending")   # pending|won|lost|void
    combo: Mapped[Combo] = relationship(back_populates="legs")
    market: Mapped[Market] = relationship()


class DailyFeature(Base):
    """Today's featured question: its favourite option carries the odds boost, and anyone can make a free pick on it."""
    __tablename__ = "daily_features"
    day: Mapped[str] = mapped_column(String(10), primary_key=True)          # YYYY-MM-DD (UTC)
    market_id: Mapped[int] = mapped_column(ForeignKey("markets.id"))        # the boosted option
    boost: Mapped[float] = mapped_column(Float, default=1.25)
    market: Mapped[Market] = relationship()


class FreePick(Base):
    """One free pick per wallet per day on the featured question. Points only, no money."""
    __tablename__ = "free_picks"
    id: Mapped[int] = mapped_column(primary_key=True)
    wallet: Mapped[str] = mapped_column(String(64), index=True)
    day: Mapped[str] = mapped_column(String(10))
    market_id: Mapped[int] = mapped_column(ForeignKey("markets.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    market: Mapped[Market] = relationship()
    __table_args__ = (UniqueConstraint("wallet", "day"),)


engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False, "timeout": 15} if DATABASE_URL.startswith("sqlite") else {})

if DATABASE_URL.startswith("sqlite:///"):
    from sqlalchemy import event

    @event.listens_for(engine, "connect")
    def _sqlite_wal(conn, _):
        # WAL lets the site keep reading while the worker writes; busy_timeout waits instead of failing
        cur = conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA busy_timeout=15000")
        cur.close()
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


# Columns added after the first deploy; create_all does not alter existing tables.
_ADDED_COLUMNS = {
    "stories": {"image_url": "VARCHAR(1000) DEFAULT ''"},
    "articles": {"image_url": "VARCHAR(1000) DEFAULT ''"},
    "markets": {"group_title": "VARCHAR(300)", "option_label": "VARCHAR(120)", "cheat_usd": "FLOAT",
                "cheat_label": "VARCHAR(200) DEFAULT ''", "recipe_hash": "VARCHAR(64) DEFAULT ''",
                "seal_sig": "VARCHAR(120) DEFAULT ''", "sealed_at": "DATETIME"},
}


def init_db() -> None:
    from sqlalchemy import inspect, text
    Base.metadata.create_all(engine)
    insp = inspect(engine)
    with engine.begin() as conn:
        for table, cols in _ADDED_COLUMNS.items():
            have = {c["name"] for c in insp.get_columns(table)}
            for name, ddl in cols.items():
                if name not in have:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))
        # The feed sorts stories by whether they have open questions and loads each story's questions and articles.
        # Without these, that is a full scan of every question for every story (seconds on a small server).
        for name, target in (("ix_markets_story_status", "markets (story_id, status)"), ("ix_markets_status", "markets (status)"),
                             ("ix_articles_story", "articles (story_id)"), ("ix_stories_status_updated", "stories (status, updated_at)")):
            conn.execute(text(f"CREATE INDEX IF NOT EXISTS {name} ON {target}"))
