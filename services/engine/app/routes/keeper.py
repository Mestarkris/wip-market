"""Keeper endpoints: the off-chain worker that opens, settles and pays on Solana."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import combos as C
from ..db import Combo, Market, PriceSnapshot, StoryEvent, utcnow
from ..deps import get_db, keeper
from ..deps import market_or_404 as _market
from ..serialize import market_out

router = APIRouter()


@router.get("/keeper/combos-to-pay", dependencies=[Depends(keeper)])
def combos_to_pay(db: Session = Depends(get_db)):
    return [{"id": c.id, "wallet": c.wallet, "amount": c.payout, "result": c.result, "memo": f"wip-payout:{c.id}"}
            for c in C.to_pay(db)]


@router.post("/keeper/combos/{combo_id}/paying", dependencies=[Depends(keeper)])
def combo_paying(combo_id: int, db: Session = Depends(get_db)):
    """Claim a payout before sending it, so a crash can never pay the same combo twice."""
    c = db.get(Combo, combo_id)
    if not c or c.status != "settled" or not c.payout:
        raise HTTPException(409, "not payable")
    c.status = "paying"
    db.commit()
    return {"ok": True}


class PaidIn(BaseModel):
    signature: str


@router.post("/keeper/combos/{combo_id}/paid", dependencies=[Depends(keeper)])
def combo_paid(combo_id: int, body: PaidIn, db: Session = Depends(get_db)):
    c = db.get(Combo, combo_id)
    if not c or c.status != "paying":
        raise HTTPException(409, "not being paid")
    c.status, c.payout_sig, c.paid_at = "paid", body.signature, utcnow()
    db.commit()
    return C.combo_out(c)


# ---------- keeper ----------
@router.get("/keeper/to-create", dependencies=[Depends(keeper)])
def to_create(db: Session = Depends(get_db)):
    ms = db.scalars(select(Market).where(Market.status == "approved", Market.onchain_pubkey.is_(None))).all()
    return [market_out(m) for m in ms]


class CreatedIn(BaseModel):
    pubkey: str
    signature: str
    close_time: str | None = None


@router.post("/keeper/markets/{market_id}/created", dependencies=[Depends(keeper)])
def created(market_id: int, body: CreatedIn, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    m.onchain_pubkey, m.create_signature, m.status = body.pubkey, body.signature, "live"
    m.last_yes_price = m.initial_probability
    db.add(PriceSnapshot(market_id=m.id, yes_price=m.initial_probability))
    db.add(StoryEvent(story_id=m.story_id, kind="market", text=f"Market opened: “{m.question}”"))
    db.commit()
    return market_out(m)


@router.get("/keeper/to-resolve", dependencies=[Depends(keeper)])
def to_resolve(db: Session = Depends(get_db)):
    ms = db.scalars(select(Market).where(Market.status == "final", Market.onchain_pubkey.is_not(None))).all()
    return [market_out(m) for m in ms if m.resolution and not m.resolution.onchain_signature]


class ResolvedIn(BaseModel):
    signature: str


@router.post("/keeper/markets/{market_id}/resolved", dependencies=[Depends(keeper)])
def resolved(market_id: int, body: ResolvedIn, db: Session = Depends(get_db)):
    m = _market(db, market_id)
    if not m.resolution:
        raise HTTPException(400, "no resolution")
    m.resolution.onchain_signature = body.signature
    db.commit()
    return market_out(m)


class SnapshotIn(BaseModel):
    market_id: int
    yes_price: float = Field(ge=0, le=1)


@router.post("/keeper/snapshots", dependencies=[Depends(keeper)])
def snapshots(body: list[SnapshotIn], db: Session = Depends(get_db)):
    for s in body:
        m = db.get(Market, s.market_id)
        if not m:
            continue
        if m.last_yes_price is None or abs(m.last_yes_price - s.yes_price) >= 0.002:
            db.add(PriceSnapshot(market_id=m.id, yes_price=s.yes_price))
        m.last_yes_price = s.yes_price
    db.commit()
    return {"ok": True}


# ---------- sealing recipes on Solana ----------
@router.get("/keeper/to-seal", dependencies=[Depends(keeper)])
def to_seal(db: Session = Depends(get_db)):
    """Open questions whose recipe hash is not on-chain yet, one entry per question, oldest first, five per memo."""
    from .. import integrity
    ms = db.scalars(select(Market).where(Market.status == "live", Market.recipe_hash != "", Market.seal_sig == "")
                    .order_by(Market.id).limit(200)).all()
    groups: dict[tuple, list[Market]] = {}
    for m in ms:
        groups.setdefault((m.story_id, m.group_title or m.id), []).append(m)
    batch = list(groups.values())[:5]
    entries = [(g[0].id, g[0].recipe_hash) for g in batch]
    return {"memo": integrity.seal_memo(entries) if entries else "", "market_ids": [m.id for g in batch for m in g]}


class SealedIn(BaseModel):
    market_ids: list[int]
    signature: str


@router.post("/keeper/sealed", dependencies=[Depends(keeper)])
def sealed(body: SealedIn, db: Session = Depends(get_db)):
    now = utcnow()
    for m in db.scalars(select(Market).where(Market.id.in_(body.market_ids))).all():
        m.seal_sig, m.sealed_at = body.signature, now
    db.commit()
    return {"ok": True, "sealed": len(body.market_ids)}
