"""One full news cycle: ingest -> cluster -> draft. Used by the worker and the admin 'run now' button."""
import logging

from sqlalchemy.orm import Session

from .cluster import assign_articles
from .drafting import run_drafting
from .house import ensure_questions
from .ingest import backfill_images, ingest_all

log = logging.getLogger("wip.pipeline")


def run_news_cycle(db: Session) -> dict:
    new = ingest_all(db)
    touched = assign_articles(db)
    drafts = run_drafting(db, touched)
    try:
        photos = backfill_images(db)
    except Exception as exc:  # photos are nice to have; never block the cycle
        log.warning("image backfill failed: %s", exc)
        photos = 0
    try:
        opened = ensure_questions(db)
    except Exception as exc:
        log.warning("house questions failed: %s", exc)
        db.rollback()
        opened = 0
    stats = {"new_articles": new, "stories_touched": len(touched), "drafts": drafts, "photos": photos, "house": opened}
    log.info("news cycle %s", stats)
    return stats
