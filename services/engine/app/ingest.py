"""Fetch RSS feeds and store new articles (deduplicated by URL)."""
import logging
import re
from datetime import datetime, timezone
from urllib.parse import urlparse

import feedparser
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import MAX_ARTICLES_PER_FEED, OFFLINE
from .db import Article, Source
from .feeds import FEEDS

log = logging.getLogger("wip.ingest")
_TAGS = re.compile(r"<[^>]+>")
UA = {"User-Agent": "WIPMarketBot/0.1 (+news-to-market research prototype)"}


def outlet_of(url: str) -> str:
    host = urlparse(url).netloc.lower()
    host = host.removeprefix("www.").removeprefix("feeds.")
    return ".".join(host.split(".")[-2:]) if host.count(".") >= 2 and not host.endswith(".co.uk") else host


def _good_link(url: str) -> bool:
    u = urlparse(url)
    host = u.netloc.lower()
    return (u.scheme in ("http", "https") and "undefined" not in host and "." in host
            and re.fullmatch(r"[a-z0-9.-]+", host) is not None and u.path not in ("", "/"))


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


_IMG = re.compile(r"<img[^>]+src=[\"']([^\"']+)[\"']", re.I)
_OG = re.compile(r"<meta[^>]+(?:property|name)=[\"'](?:og:image|twitter:image)[\"'][^>]*>", re.I)
_CONTENT = re.compile(r"content=[\"']([^\"']+)[\"']", re.I)


def _good_image(url: str) -> bool:
    u = url.lower()
    return u.startswith("https://") and not any(x in u for x in (".svg", "pixel", "1x1", "spacer", "logo", "favicon"))


def image_of(entry) -> str:
    """Best photo for a feed entry: media:content / media:thumbnail, an image enclosure, or an <img> in the body."""
    cands: list[tuple[int, str]] = []
    for key in ("media_content", "media_thumbnail"):
        for m in getattr(entry, key, None) or []:
            url = m.get("url", "")
            if m.get("medium", "image") in ("image", "") or key == "media_thumbnail":
                cands.append((int(m.get("width") or 0), url))
    for l in getattr(entry, "links", None) or []:
        if l.get("rel") == "enclosure" and str(l.get("type", "")).startswith("image"):
            cands.append((0, l.get("href", "")))
    for key in ("summary", "content"):
        raw = getattr(entry, key, "")
        if isinstance(raw, list):
            raw = " ".join(c.get("value", "") for c in raw)
        m = _IMG.search(raw or "")
        if m:
            cands.append((0, m.group(1)))
    cands = [(w, u.replace("&amp;", "&")) for w, u in cands if _good_image(u)]
    return upsize(max(cands, key=lambda c: c[0])[1]) if cands else ""


def upsize(url: str) -> str:
    """Ask image CDNs for a card-sized photo instead of a thumbnail."""
    return re.sub(r"ichef\.bbci\.co\.uk/(ace/standard|news)/\d+/", r"ichef.bbci.co.uk/\1/976/", url)


def og_image(html: str) -> str:
    for tag in _OG.findall(html[:2_000_000]):
        m = _CONTENT.search(tag)
        if m and _good_image(m.group(1)):
            return m.group(1).replace("&amp;", "&")
    return ""


def parse_feed(content: bytes, feed_url: str, category: str) -> list[dict]:
    parsed = feedparser.parse(content)
    out = []
    for e in parsed.entries[:MAX_ARTICLES_PER_FEED]:
        link = getattr(e, "link", "")
        title = _TAGS.sub("", getattr(e, "title", "")).strip()
        if not link or not title or not _good_link(link):
            continue        # feeds sometimes ship broken links, e.g. https://www.bbc.co.ukundefined/
        summary = _TAGS.sub("", getattr(e, "summary", "")).strip()[:1200]
        out.append({"url": link, "title": title, "summary": summary, "published_at": _published(e),
                    "outlet": outlet_of(link) or outlet_of(feed_url), "category_hint": category,
                    "image_url": image_of(e)})
    return out


def store_articles(db: Session, items: list[dict]) -> list[Article]:
    new: list[Article] = []
    for it in items:
        if db.scalar(select(Article.id).where(Article.url == it["url"])):
            continue
        src = get_or_create_source(db, it["outlet"])
        art = Article(url=it["url"], title=it["title"][:500], summary=it["summary"], outlet=it["outlet"],
                      category_hint=it["category_hint"], image_url=it.get("image_url", ""), published_at=it["published_at"], source_id=src.id)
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


def backfill_images(db: Session, limit: int = 12) -> int:
    """Give recent stories a photo: an article's feed image, else the og:image of its first article page."""
    from .db import Story
    stories = db.scalars(select(Story).where(Story.image_url == "", Story.status == "active", Story.is_demo.is_(False))
                         .order_by(Story.updated_at.desc()).limit(limit * 3)).all()
    found = 0
    with httpx.Client(timeout=6, headers=UA, follow_redirects=True) as http:
        tried = 0
        for s in stories:
            img = next((a.image_url for a in s.articles if a.image_url), "")
            if not img and s.articles and tried < limit and not OFFLINE:
                tried += 1
                try:
                    r = http.get(s.articles[0].url)
                    img = og_image(r.text) if r.status_code == 200 else ""
                except Exception:
                    img = ""
            if img:
                s.image_url = img[:1000]
                found += 1
    db.commit()
    return found
