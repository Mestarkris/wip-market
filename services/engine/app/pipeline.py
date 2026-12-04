"""One full news cycle: ingest -> cluster -> draft. Used by the worker and the admin 'run now' button."""
import logging

from sqlalchemy.orm import Session

from .cluster import assign_articles
from .drafting import run_drafting
from .ingest import ingest_all

log = logging.getLogger("wip.pipeline")


def run_news_cycle(db: Session) -> dict:
    new = ingest_all(db)
    touched = assign_articles(db)
    drafts = run_drafting(db, touched)
    stats = {"new_articles": new, "stories_touched": len(touched), "drafts": drafts}
    log.info("news cycle %s", stats)
    return stats
