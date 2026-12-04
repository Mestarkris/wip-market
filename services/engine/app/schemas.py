"""Pydantic contracts for every Claude call. Claude must return exactly these shapes."""
from typing import Literal

from pydantic import BaseModel, Field

Template = Literal["BINARY_DEADLINE", "CONFIRMATION", "PRICE_THRESHOLD"]
Stage = Literal["RUMOUR", "CONFIRMED", "DEVELOPING", "RESOLVED"]
Category = Literal["crypto", "economy", "tech", "business", "entertainment", "sports", "politics", "science", "other"]


class MarketDraftOut(BaseModel):
    template: Template
    question: str = Field(description="One clear yes/no question ending with '?', including the deadline date")
    short_name: str = Field(description="Same question shortened to at most 60 characters")
    rules_text: str = Field(description="Exactly what counts as YES and as NO, edge cases, and what happens if unclear")
    resolution_source: str = Field(description="Named authoritative source, e.g. 'Official SEC press release' or 'Pyth BTC/USD'")
    close_time_iso: str = Field(description="UTC ISO-8601 deadline after which the question is judged")
    initial_probability: float = Field(description="Your probability of YES between 0.05 and 0.95")
    probability_method: Literal["market_consensus", "historical_base_rate", "analyst_consensus", "model_estimate"]
    follow_up_if: Literal["yes", "no", "none"] = Field(
        description="If this is a follow-up that should only open after the FIRST draft resolves, the required outcome; "
                    "'none' for independent markets")


class StoryAnalysis(BaseModel):
    title: str = Field(description="Neutral headline for the storyline, max 90 characters")
    category: Category
    stage: Stage
    key_claim: str = Field(description="The central uncertain claim in one sentence")
    ethics_flags: list[str] = Field(description="Reasons this story must NOT get markets; empty list if none")
    market_worthy: bool
    reasons: list[str]
    drafts: list[MarketDraftOut] = Field(description="0-3 market drafts; the first one is the primary market")


class ResolutionOut(BaseModel):
    outcome: Literal["yes", "no", "unclear"]
    confidence: float = Field(description="0 to 1")
    evidence_urls: list[str]
    reasoning_summary: str = Field(description="Two or three sentences citing the evidence")
