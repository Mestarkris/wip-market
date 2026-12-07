"""House-backed combos: several picks at fixed multiplied odds, paid in test USDC on Solana devnet.

Single picks stay non-custodial on pm-AMM. A combo cannot be built from pm-AMM positions, so the house
(the keeper wallet) takes the other side: the player sends the stake to the keeper with a memo naming the
quote, the engine checks that transfer on-chain, and when every leg wins the keeper pays out automatically.
"""
import logging
import math
import time
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import integrity
from .config import (
    COMBO_EDGE,
    COMBO_HOUSE_LIMIT,
    COMBO_MAX_ODDS,
    COMBO_MAX_PAYOUT,
    COMBO_QUOTE_SECS,
    KEEPER_PUBKEY,
    SOLANA_RPC_URL,
    USDC_DECIMALS,
    USDC_MINT,
)
from .db import Combo, ComboLeg, Market, utcnow
from .extras import boost_for

log = logging.getLogger("wip.combos")
MIN_LEGS, MAX_LEGS = 1, 8
MIN_ODDS = 1.1
MIN_PRICE, MAX_PRICE = 0.03, 0.97
LATE_GRACE_SECS = 60
QUESTION_LIMIT_X = 4          # the house owes at most this many max payouts on any one question, across all wallets


class ComboError(ValueError):
    pass


def side_price(m: Market, side: str) -> float:
    p = m.last_yes_price if m.last_yes_price is not None else m.initial_probability
    p = p if side == "yes" else 1 - p
    return min(MAX_PRICE, max(MIN_PRICE, p))


def combined_odds(leg_odds: list[float]) -> float:
    return round(min(COMBO_MAX_ODDS, math.prod(leg_odds) * (1 - COMBO_EDGE)), 2)


def memo_for(combo_id: int) -> str:
    return f"wip-combo:{combo_id}"


def question_liability(db: Session, m: Market) -> float:
    """What the house already owes on open bets that include any option of this question."""
    same = select(Market.id).where(Market.story_id == m.story_id, Market.group_title == m.group_title) \
        if m.group_title else select(Market.id).where(Market.id == m.id)
    ids = select(ComboLeg.combo_id).where(ComboLeg.market_id.in_(same))
    return db.scalar(select(func.coalesce(func.sum(Combo.potential_payout), 0.0))
                     .where(Combo.status == "open", Combo.id.in_(ids))) or 0.0


def open_liability(db: Session) -> float:
    return db.scalar(select(func.coalesce(func.sum(Combo.potential_payout), 0.0))
                     .where(Combo.status == "open")) or 0.0


def quote(db: Session, wallet: str, stake: float, legs: list[tuple[int, str]]) -> Combo:
    if not (MIN_LEGS <= len(legs) <= MAX_LEGS):
        raise ComboError(f"A bet has {MIN_LEGS} to {MAX_LEGS} picks")
    if len({mid for mid, _ in legs}) != len(legs):
        raise ComboError("Each question can be in a combo once")
    if not (1 <= stake <= 1000):
        raise ComboError("Stake must be between $1 and $1,000")
    now = utcnow()
    markets = {m.id: m for m in db.scalars(select(Market).where(Market.id.in_([mid for mid, _ in legs]))).all()}
    stories: set[int] = set()
    rows = []
    for mid, side in legs:
        m = markets.get(mid)
        if not m or m.status != "live" or not (m.onchain_pubkey or m.origin == "house"):
            raise ComboError(f"Question #{mid} is not open for trading")
        if m.close_time <= now + timedelta(minutes=2):
            raise ComboError(f"Question #{mid} closes too soon to bet on")
        if side not in ("yes", "no"):
            raise ComboError("Side must be yes or no")
        if integrity.is_free_play(m):
            raise ComboError("Wikipedia reader questions are free play: anyone can add page views, so no money rides on "
                             "them. Make a free pick instead")
        try:
            live = integrity.live_yes(m, now)
        except integrity.Stale as e:
            raise ComboError(str(e)) from e
        if live is not None:
            m.last_yes_price = round(min(0.99, max(0.01, live)), 4)
        if m.story_id in stories:
            raise ComboError("One pick per story: picks on the same story move together")
        stories.add(m.story_id)
        price = side_price(m, side)
        rows.append((m, side, price, round(1 / price * boost_for(db, m.id, side), 4)))
    odds = combined_odds([r[3] for r in rows])
    if odds < MIN_ODDS:
        raise ComboError("This pick is too likely to pay more than the stake. Add another pick or choose the other side")
    payout = round(stake * odds, 2)
    if payout > COMBO_MAX_PAYOUT:
        raise ComboError(f"Max payout is ${COMBO_MAX_PAYOUT:,.0f}. Lower the stake to ${COMBO_MAX_PAYOUT / odds:,.2f} or less")
    for m, *_ in rows:
        if question_liability(db, m) + payout > QUESTION_LIMIT_X * COMBO_MAX_PAYOUT:
            raise ComboError(f"The house has taken enough on “{m.group_title or m.question}”. Try a smaller stake or another question")
    if open_liability(db) + payout > COMBO_HOUSE_LIMIT:
        raise ComboError("The house is at its limit for open combos. Try a smaller stake later")
    c = Combo(wallet=wallet, stake=round(stake, 2), odds=odds, potential_payout=payout, status="quoted",
              expires_at=now + timedelta(seconds=COMBO_QUOTE_SECS))
    c.legs = [ComboLeg(market_id=m.id, side=side, price=price, odds=o) for m, side, price, o in rows]
    db.add(c)
    db.commit()
    return c


# ---------- payment check ----------
def _rpc(method: str, params: list):
    r = httpx.post(SOLANA_RPC_URL, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, timeout=15)
    r.raise_for_status()
    body = r.json()
    if "error" in body:
        raise ComboError(f"RPC error: {body['error'].get('message', body['error'])}")
    return body.get("result")


def fetch_tx(signature: str, attempts: int = 10):
    for i in range(attempts):
        tx = _rpc("getTransaction", [signature, {"encoding": "jsonParsed", "commitment": "confirmed",
                                                 "maxSupportedTransactionVersion": 0}])
        if tx:
            return tx
        time.sleep(1.5)
    return None


def check_payment(tx: dict, wallet: str, combo_id: int, stake: float) -> None:
    """Raise ComboError unless tx moved >= stake test USDC from wallet to the keeper with this combo's memo."""
    meta = tx.get("meta") or {}
    if meta.get("err") is not None:
        raise ComboError("That transaction failed on-chain")
    msg = tx["transaction"]["message"]
    signers = {k["pubkey"] for k in msg.get("accountKeys", []) if isinstance(k, dict) and k.get("signer")}
    if wallet not in signers:
        raise ComboError("The payment was not signed by this wallet")
    memo = memo_for(combo_id)
    has_memo = any(ix.get("program") == "spl-memo" and ix.get("parsed") == memo for ix in msg.get("instructions", [])) \
        or any(f'"{memo}"' in line for line in meta.get("logMessages") or [])
    if not has_memo:
        raise ComboError("The payment is missing this combo's memo")

    def balances(key: str) -> dict[str, int]:
        out: dict[str, int] = {}
        for b in meta.get(key) or []:
            if b.get("mint") == USDC_MINT and b.get("owner"):
                out[b["owner"]] = out.get(b["owner"], 0) + int(b["uiTokenAmount"]["amount"])
        return out
    pre, post = balances("preTokenBalances"), balances("postTokenBalances")
    need = round(stake * 10 ** USDC_DECIMALS)
    got = post.get(KEEPER_PUBKEY, 0) - pre.get(KEEPER_PUBKEY, 0)
    sent = pre.get(wallet, 0) - post.get(wallet, 0)
    if got < need or sent < need:
        raise ComboError(f"The payment moved {got / 10 ** USDC_DECIMALS:.2f} test USDC, the stake is {stake:.2f}")


def confirm_payment(db: Session, combo: Combo, signature: str, tx: dict | None = None) -> Combo:
    if combo.status != "quoted":
        if combo.deposit_sig == signature:
            return combo
        raise ComboError("This combo is already paid")
    if db.scalar(select(Combo.id).where(Combo.deposit_sig == signature)):
        raise ComboError("That payment is already used by another combo")
    tx = tx or fetch_tx(signature)
    if not tx:
        raise ComboError("The payment is not confirmed yet. Try again in a few seconds")
    check_payment(tx, combo.wallet, combo.id, combo.stake)
    combo.deposit_sig = signature
    bt = tx.get("blockTime")
    paid_at = datetime.fromtimestamp(bt, UTC).replace(tzinfo=None) if bt else utcnow()
    if paid_at > combo.expires_at + timedelta(seconds=LATE_GRACE_SECS):
        # the odds are gone; give the money back rather than keep it
        combo.status, combo.result, combo.payout, combo.settled_at = "settled", "refund", combo.stake, utcnow()
    else:
        combo.status = "open"
        move_house_lines(combo)
        from .db import PriceSnapshot
        for leg in combo.legs:      # house odds have no chain to read history from, so record each move
            if leg.market.origin == "house" and leg.market.last_yes_price is not None:
                db.add(PriceSnapshot(market_id=leg.market_id, yes_price=leg.market.last_yes_price))
    db.commit()
    return combo


def move_house_lines(combo: Combo) -> None:
    """House odds move with the money: each backed side gets a little shorter for the next bettor."""
    step = min(0.03, combo.stake / 2000)
    for leg in combo.legs:
        m = leg.market
        if m.origin != "house":
            continue
        p = m.last_yes_price if m.last_yes_price is not None else m.initial_probability
        p = p + step if leg.side == "yes" else p - step
        m.last_yes_price = round(min(0.95, max(0.05, p)), 4)


# ---------- settlement ----------
def _leg_result(leg: ComboLeg) -> str:
    m = leg.market
    if m.status == "voided":
        return "void"
    r = m.resolution
    if r and r.final:
        return "won" if r.outcome == leg.side else "lost"
    return "pending"


def settle(db: Session) -> dict:
    """Settle open combos: lost as soon as one leg loses, won when every leg has won (void legs drop out)."""
    stats = {"won": 0, "lost": 0, "void": 0}
    now = utcnow()
    for c in db.scalars(select(Combo).where(Combo.status == "open")).all():
        for leg in c.legs:
            leg.result = _leg_result(leg)
        results = [leg.result for leg in c.legs]
        if "lost" in results:
            c.result, c.payout = "lost", 0.0
        elif "pending" in results:
            continue
        elif all(r == "void" for r in results):
            c.result, c.payout = "void", c.stake
        else:
            won = [leg.odds for leg in c.legs if leg.result == "won"]
            c.result = "won"
            c.payout = round(max(c.stake, min(c.potential_payout, c.stake * combined_odds(won))), 2) \
                if len(won) < len(c.legs) else c.potential_payout
        c.status, c.settled_at = "settled", now
        stats[c.result] += 1
    # quotes nobody paid for
    db.query(Combo).filter(Combo.status == "quoted", Combo.expires_at < now - timedelta(hours=1)).update({"status": "expired"})
    db.commit()
    return stats


def to_pay(db: Session) -> list[Combo]:
    return db.scalars(select(Combo).where(Combo.status == "settled", Combo.payout > 0)).all()


# ---------- views ----------
def short_wallet(w: str) -> str:
    return f"{w[:4]}…{w[-4:]}"


def combo_out(c: Combo) -> dict:
    from .serialize import iso
    return {"id": c.id, "wallet": c.wallet, "stake": c.stake, "odds": c.odds, "potential_payout": c.potential_payout,
            "payout": c.payout, "status": c.status, "result": c.result, "expires_at": iso(c.expires_at),
            "deposit_sig": c.deposit_sig, "payout_sig": c.payout_sig, "created_at": iso(c.created_at),
            "settled_at": iso(c.settled_at), "paid_at": iso(c.paid_at), "memo": memo_for(c.id),
            "legs": [{"market_id": l.market_id, "question": l.market.question, "option_label": l.market.option_label,
                      "group_title": l.market.group_title, "story_id": l.market.story_id, "side": l.side,
                      "price": l.price, "odds": l.odds, "result": l.result} for l in c.legs]}
