"""Question of the day, free picks, the players' table and flash rounds."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import cache, extras
from ..db import SessionLocal
from ..deps import PUBKEY as _PUBKEY
from ..deps import get_db
from ..serialize import market_out

router = APIRouter()


# ---------- question of the day, free picks, players ----------
@router.get("/daily")
def daily(db: Session = Depends(get_db)):
    return extras.daily_out(db, extras.feature(db))


class FreePickIn(BaseModel):
    wallet: str = Field(pattern=_PUBKEY)
    market_id: int
    signature: str = Field(min_length=40, max_length=200)


@router.get("/daily/message")
def daily_message(market_id: int, db: Session = Depends(get_db)):
    row = extras.feature(db)
    if not row:
        raise HTTPException(404, "no question of the day")
    return {"message": extras.pick_message(row.day, market_id)}


@router.post("/daily/pick")
def daily_pick(body: FreePickIn, db: Session = Depends(get_db)):
    try:
        extras.free_pick(db, body.wallet, body.market_id, body.signature)
    except extras.ExtraError as e:
        raise HTTPException(400, str(e))
    return daily_me(body.wallet, db)


@router.get("/daily/me")
def daily_me(wallet: str = Query(pattern=_PUBKEY), db: Session = Depends(get_db)):
    from ..db import FreePick
    picks = db.scalars(select(FreePick).where(FreePick.wallet == wallet)).all()
    out = extras.player_stats(picks)
    today = next((f for f in picks if f.day == extras.today()), None)
    out["today_market_id"] = today.market_id if today else None
    out["free_play_ids"] = [f.market_id for f in picks if f.day.startswith("q")]
    return out


# ---------- free play (Wikipedia reader questions: points, never money) ----------
@router.get("/play/message")
def play_message(market_id: int):
    return {"message": extras.play_message(market_id)}


@router.post("/play/pick")
def play_pick(body: FreePickIn, db: Session = Depends(get_db)):
    try:
        extras.free_play(db, body.wallet, body.market_id, body.signature)
    except extras.ExtraError as e:
        raise HTTPException(400, str(e))
    return daily_me(body.wallet, db)


@router.get("/players")
def players(db: Session = Depends(get_db)):
    return extras.players(db)



# ---------- flash ----------
def _flash():
    with SessionLocal() as db:
        return {"open": [market_out(m) for m in extras.flash_open(db)],
                "recent": [market_out(m) for m in extras.flash_recent(db)]}


cache.register("flash", _flash)


@router.get("/flash")
def flash(request: Request):
    return cache.respond(request, "flash", 10, _flash)
