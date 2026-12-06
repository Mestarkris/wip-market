"""House bets: quotes, payment checks, the bettor's list, public wins, cash out."""
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import combos as C
from .. import extras
from ..config import (
    COMBO_EDGE,
    COMBO_MAX_ODDS,
    COMBO_MAX_PAYOUT,
    COMBO_QUOTE_SECS,
    KEEPER_PUBKEY,
    USDC_MINT,
)
from ..db import Combo
from ..deps import PUBKEY as _PUBKEY
from ..deps import get_db
from ..serialize import iso

router = APIRouter()


# ---------- house combos ----------


@router.get("/combos/config")
def combos_config():
    return {"house": KEEPER_PUBKEY, "mint": USDC_MINT, "edge": COMBO_EDGE, "max_payout": COMBO_MAX_PAYOUT,
            "max_odds": COMBO_MAX_ODDS, "min_legs": C.MIN_LEGS, "max_legs": C.MAX_LEGS, "quote_secs": COMBO_QUOTE_SECS}


class ComboLegIn(BaseModel):
    market_id: int
    side: str = Field(pattern="^(yes|no)$")


class QuoteIn(BaseModel):
    wallet: str = Field(pattern=_PUBKEY)
    stake: float
    legs: list[ComboLegIn]


@router.post("/combos/quote")
def combo_quote(body: QuoteIn, db: Session = Depends(get_db)):
    try:
        return C.combo_out(C.quote(db, body.wallet, body.stake, [(l.market_id, l.side) for l in body.legs]))
    except C.ComboError as e:
        raise HTTPException(400, str(e))


class PayIn(BaseModel):
    signature: str = Field(min_length=64, max_length=128)


@router.post("/combos/{combo_id}/pay")
def combo_pay(combo_id: int, body: PayIn, db: Session = Depends(get_db)):
    c = db.get(Combo, combo_id)
    if not c:
        raise HTTPException(404, "combo not found")
    try:
        return C.combo_out(C.confirm_payment(db, c, body.signature))
    except C.ComboError as e:
        raise HTTPException(400, str(e))


@router.get("/combos")
def list_combos(wallet: str = Query(pattern=_PUBKEY), db: Session = Depends(get_db)):
    cs = db.scalars(select(Combo).where(Combo.wallet == wallet, Combo.status != "quoted", Combo.status != "expired")
                    .order_by(Combo.created_at.desc()).limit(100)).all()
    return [C.combo_out(c) for c in cs]


@router.get("/wins")
def recent_wins(db: Session = Depends(get_db)):
    cs = db.scalars(select(Combo).where(Combo.status == "paid", Combo.result == "won")
                    .order_by(Combo.paid_at.desc()).limit(20)).all()
    return [{"id": c.id, "wallet": C.short_wallet(c.wallet), "payout": c.payout, "odds": c.odds, "legs": len(c.legs),
             "paid_at": iso(c.paid_at), "payout_sig": c.payout_sig} for c in cs]



# ---------- cash out ----------
@router.get("/combos/{combo_id}/cashout")
def cashout_quote(combo_id: int, db: Session = Depends(get_db)):
    c = db.get(Combo, combo_id)
    if not c:
        raise HTTPException(404, "combo not found")
    value, why = extras.cashout_value(c)
    return {"value": value, "reason": why, "message": extras.cashout_message(c.id, value) if value else None}


class CashoutIn(BaseModel):
    value: float = Field(gt=0)
    signature: str = Field(min_length=40, max_length=200)


@router.post("/combos/{combo_id}/cashout")
def cashout(combo_id: int, body: CashoutIn, db: Session = Depends(get_db)):
    c = db.get(Combo, combo_id)
    if not c:
        raise HTTPException(404, "combo not found")
    try:
        return C.combo_out(extras.cash_out(db, c, body.value, body.signature))
    except extras.ExtraError as e:
        raise HTTPException(400, str(e))
