"""Fetch RSS feeds and store new articles (deduplicated by URL)."""
import logging
import re
from datetime import datetime, timezone
from urllib.parse import urlparse

import feedparser
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import MAX_ARTICLES_PER_FEED
from .db import Article, Source
from .feeds import FEEDS

log = logging.getLogger("wip.ingest")
_TAGS = re.compile(r"<[^>]+>")
UA = {"User-Agent": "WIPMarketBot/0.1 (+news-to-market research prototype)"}


def outlet_of(url: str) -> str:
    host = urlparse(url).netloc.lower()
    host = host.removeprefix("www.").removeprefix("feeds.")
    return ".".join(host.split(".")[-2:]) if host.count(".") >= 2 and not host.endswith(".co.uk") else host


def get_or_create_source(db: Session, handle: str, name: str | None = None) -> Source:
    src = db.scalar(select(Source).where(Source.handle == handle))
    if not src:
        src = Source(handle=handle, name=name or handle)
        db.add(src)
        db.flush()
    return src


def _published(entry) -> datetime:
    for key in ("published_parsed", "updated_parsed"):
        if getattr(entry, key, None):
            return datetime(*getattr(entry, key)[:6], tzinfo=timezone.utc).replace(tzinfo=None)
    return datetime.now(timezone.utc).replace(tzinfo=None)


def parse_feed(content: bytes, feed_url: str, category: str) -> list[dict]:
    parsed = feedparser.parse(content)
    out = []
    for e in parsed.entries[:MAX_ARTICLES_PER_FEED]:
        link = getattr(e, "link", "")
        title = _TAGS.sub("", getattr(e, "title", "")).strip()
        if not link or not title:
            continue
        summary = _TAGS.sub("", getattr(e, "summary", "")).strip()[:1200]
        out.append({"url": link, "title": title, "summary": summary, "published_at": _published(e),
                    "outlet": outlet_of(link) or outlet_of(feed_url), "category_hint": category})
    return out


def store_articles(db: Session, items: list[dict]) -> list[Article]:
    new: list[Article] = []
    for it in items:
        if db.scalar(select(Article.id).where(Article.url == it["url"])):
            continue
        src = get_or_create_source(db, it["outlet"])
        art = Article(url=it["url"], title=it["title"][:500], summary=it["summary"], outlet=it["outlet"],
                      category_hint=it["category_hint"], published_at=it["published_at"], source_id=src.id)
        db.add(art)
        new.append(art)
    db.flush()
    return new


def ingest_all(db: Session, feeds: dict[str, list[str]] | None = None) -> int:
    count = 0
    with httpx.Client(timeout=15, headers=UA, follow_redirects=True) as http:
        for category, urls in (feeds or FEEDS).items():
            for url in urls:
                try:
                    r = http.get(url)
                    r.raise_for_status()
                    count += len(store_articles(db, parse_feed(r.content, url, category)))
                except Exception as exc:  # one bad feed must not stop the others
                    log.warning("feed failed %s: %s", url, exc)
    db.commit()
    return count
