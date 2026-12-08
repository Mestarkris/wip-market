"""A small response cache for the heavy read endpoints (stories, markets, flash).

Building the story list touches every story, article and market, which takes seconds on a small server, and every
open browser asks for it every 30 seconds. So the JSON is built once and kept: a fresh copy is served straight away,
a stale one is served while a background thread rebuilds it, and the worker rebuilds the common ones every cycle.
Readers therefore never wait for the database; they see data at most one worker cycle old.
"""
import gzip
import json
import logging
import os
import threading
import time
from typing import Callable

log = logging.getLogger("wip.cache")
ENABLED = os.getenv("READ_CACHE", "1") == "1"      # the tests turn it off so every read is live
_lock = threading.Lock()
_store: dict[str, tuple[float, bytes, bytes]] = {}     # built at, JSON, the same JSON gzipped
_busy: set[str] = set()
_builders: dict[str, Callable[[], object]] = {}


def _build(key: str, fn: Callable[[], object]) -> tuple[bytes, bytes]:
    body = json.dumps(fn(), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz = gzip.compress(body, compresslevel=5)        # compressed once here, not once per reader
    with _lock:
        _store[key] = (time.time(), body, gz)
    return body, gz


def _refresh(key: str, fn: Callable[[], object]) -> None:
    try:
        _build(key, fn)
    except Exception:
        log.exception("cache rebuild failed for %s", key)
    finally:
        with _lock:
            _busy.discard(key)


def get(key: str, ttl: float, fn: Callable[[], object]) -> tuple[bytes, bytes | None]:
    """(JSON, gzipped JSON) for `key`. `fn` must open its own database session (it may run on another thread)."""
    if not ENABLED:
        return json.dumps(fn(), ensure_ascii=False, separators=(",", ":")).encode("utf-8"), None
    _builders[key] = fn
    with _lock:
        hit = _store.get(key)
        fresh = hit is not None and time.time() - hit[0] < ttl
        start = hit is not None and not fresh and key not in _busy
        if start:
            _busy.add(key)
    if hit is None:
        return _build(key, fn)          # first ever request for this key: build it now
    if start:
        threading.Thread(target=_refresh, args=(key, fn), daemon=True).start()
    return hit[1], hit[2]


def respond(request, key: str, ttl: float, fn: Callable[[], object]):
    """A ready JSON response, gzipped when the reader accepts it."""
    from fastapi import Response
    body, gz = get(key, ttl, fn)
    if gz is not None and "gzip" in request.headers.get("accept-encoding", ""):
        return Response(content=gz, media_type="application/json", headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"})
    return Response(content=body, media_type="application/json")


def warm(keys: tuple[str, ...]) -> None:
    """Rebuild these keys now (called by the worker each cycle), so readers always find a ready copy."""
    for key in keys:
        fn = _builders.get(key)
        if fn:
            _refresh(key, fn)


def register(key: str, fn: Callable[[], object]) -> None:
    _builders[key] = fn


def clear() -> None:
    with _lock:
        _store.clear()
