"""Group articles about the same event into Stories using title-token overlap.

Simple and dependency-free on purpose (no embedding model to download). Good enough for headlines;
Claude later refines the story title, stage and category.
"""
import re
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import STORY_WINDOW_HOURS
from .db import Article, Story, StoryEvent, utcnow
from .rules import ethics_flags, guess_stage

STOP = set("""a an the and or but of to in on for with at by from as is are was were be been it its this that these
those after before over under into about amid says said say new will would could may might than more most up down
out off vs via how why what who when where which while his her their our your you we they he she them us not no yes
has have had do does did just year years week day today report reports""".split())
TOKEN = re.compile(r"[a-z0-9$€£%.]+")
THRESHOLD = 0.34


def tokens(text: str) -> set[str]:
    return {t.strip(".") for t in TOKEN.findall(text.lower()) if t.strip(".") not in STOP and len(t.strip(".")) > 2}


def similarity(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / min(len(a), len(b)) * (len(a & b) >= 2)


def assign_articles(db: Session) -> list[Story]:
    """Attach unassigned articles to an active story or start a new one. Returns touched stories."""
    since = utcnow() - timedelta(hours=STORY_WINDOW_HOURS)
    stories = db.scalars(select(Story).where(Story.status == "active", Story.updated_at >= since)).all()
    story_tokens = {s.id: set().union(*(tokens(a.title) for a in s.articles)) if s.articles else tokens(s.title)
                    for s in stories}
    touched: dict[int, Story] = {}
    pending = db.scalars(select(Article).where(Article.story_id.is_(None)).order_by(Article.published_at)).all()
    for art in pending:
        t = tokens(art.title)
        best, best_score = None, 0.0
        for s in stories:
            if s.category != art.category_hint and s.category != "other":
                continue
            sc = similarity(t, story_tokens[s.id])
            if sc > best_score:
                best, best_score = s, sc
        if best is None or best_score < THRESHOLD:
            flags = ethics_flags(f"{art.title} {art.summary}")
            best = Story(title=art.title[:400], category=art.category_hint, first_source_id=art.source_id,
                         stage=guess_stage(art.title), ethics_flags=",".join(flags),
                         status="blocked" if flags else "active")
            db.add(best)
            db.flush()
            stories.append(best)
            story_tokens[best.id] = set()
        art.story_id = best.id
        if not best.image_url and art.image_url:
            best.image_url = art.image_url
        best.updated_at = utcnow()
        story_tokens[best.id] |= t
        db.add(StoryEvent(story_id=best.id, kind="article", text=f"{art.outlet}: {art.title}", url=art.url,
                          at=art.published_at))
        touched[best.id] = best
    db.commit()
    return list(touched.values())
