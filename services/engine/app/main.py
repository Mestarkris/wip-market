"""WIP Market engine API (FastAPI): the app, its background worker, and the route modules in app/routes."""
import logging
import os
import threading
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import cache, extras, integrity, resolver
from .config import CORS_ORIGINS, INGEST_INTERVAL_SECS
from .db import SessionLocal, init_db
from .deps import get_db  # noqa: F401  (re-exported for tests and scripts)
from .pipeline import run_news_cycle
from .routes import admin, bets, keeper, play, public

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)      # one line per feed per round filled the disk
log = logging.getLogger("wip.api")

WARM = (public.STORIES_KEY, "markets:live", "markets:live,proposed", "flash")


def _worker(stop: threading.Event):
    last_news = 0.0
    cache.warm(WARM)            # ready before the first reader arrives
    while not stop.is_set():
        try:
            with SessionLocal() as db:
                if time.time() - last_news >= INGEST_INTERVAL_SECS:
                    run_news_cycle(db)
                    last_news = public.news_read_at = time.time()
                for step in (lambda: extras.ensure_flash(db), lambda: extras.feature(db),
                             lambda: integrity.backfill(db), lambda: integrity.refresh_live(db)):
                    try:
                        step()
                    except Exception:
                        log.exception("extras step failed")
                        db.rollback()
                resolver.run_resolution_cycle(db)
            # keep the heavy lists ready, so no reader ever waits for them to be built
            cache.warm(WARM)
        except Exception:
            log.exception("worker cycle failed")
        stop.wait(30)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    stop = threading.Event()
    if os.getenv("WORKER", "1") == "1":
        threading.Thread(target=_worker, args=(stop,), daemon=True).start()
    yield
    stop.set()


app = FastAPI(title="WIP Market engine", version="0.2.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])
for module in (public, bets, play, admin, keeper):
    app.include_router(module.router)
