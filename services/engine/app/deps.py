"""Shared request dependencies: a DB session per request and the two service tokens."""
from fastapi import Header, HTTPException
from sqlalchemy.orm import Session

from .config import ADMIN_TOKEN, KEEPER_TOKEN
from .db import Market, SessionLocal

PUBKEY = r"^[1-9A-HJ-NP-Za-km-z]{32,44}$"


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def admin(x_admin_token: str = Header(default="")):
    if x_admin_token != ADMIN_TOKEN:
        raise HTTPException(401, "admin token required")


def keeper(x_keeper_token: str = Header(default="")):
    if x_keeper_token != KEEPER_TOKEN:
        raise HTTPException(401, "keeper token required")


def market_or_404(db: Session, market_id: int) -> Market:
    m = db.get(Market, market_id)
    if not m:
        raise HTTPException(404, "market not found")
    return m
