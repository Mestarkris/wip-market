"""Hard product rules enforced in code, independent of what any model says."""
import re
from datetime import datetime, timedelta

ETHICS_PATTERNS = [
    r"\bkill(ed|ing|s)?\b", r"\bdeaths?\b", r"\bdead\b", r"\bdies\b", r"\bdied\b", r"\bmurder", r"\bshooting\b",
    r"\bterror", r"\bbomb", r"\bsuicide\b", r"\brape\b", r"\bsexual\b", r"\bchild(ren)?\b", r"\bminor(s)?\b",
    r"\bmassacre\b", r"\bcasualt", r"\bhostage", r"\bwar crime", r"\binjur(y|ies|ed)\b", r"\bhospitali[sz]ed\b",
    r"\bassassinat", r"\bfatal", r"\bvictims?\b", r"\bearthquake\b", r"\bhurricane\b", r"\bwildfire\b", r"\bflood",
]
_ETHICS_RE = re.compile("|".join(ETHICS_PATTERNS), re.IGNORECASE)

RUMOUR_RE = re.compile(r"\b(reportedly|rumou?r|sources? (say|said)|in talks|considering|could|may|might|weighs|"
                       r"plans? to|expected to|set to|leak(ed|s)?|exploring|nears?)\b", re.IGNORECASE)
CONFIRMED_RE = re.compile(r"\b(confirms?|confirmed|announces?|announced|officially|launches|launched|approves?|"
                          r"approved|signs?|signed|completes?|completed)\b", re.IGNORECASE)

MIN_CLOSE = timedelta(minutes=10)
MAX_CLOSE = timedelta(days=365)
ALLOWED_TEMPLATES = {"BINARY_DEADLINE", "CONFIRMATION", "PRICE_THRESHOLD"}


def ethics_flags(text: str) -> list[str]:
    return sorted({m.group(0).lower() for m in _ETHICS_RE.finditer(text)})


def guess_stage(text: str) -> str:
    if CONFIRMED_RE.search(text) and not RUMOUR_RE.search(text):
        return "CONFIRMED"
    if RUMOUR_RE.search(text):
        return "RUMOUR"
    return "DEVELOPING"


def allowed_templates(independent_sources: int) -> set[str]:
    """Outcome markets need >= 2 independent outlets; single-source stories only get CONFIRMATION markets."""
    return set(ALLOWED_TEMPLATES) if independent_sources >= 2 else {"CONFIRMATION"}


def clamp_probability(p: float) -> float:
    return min(0.95, max(0.05, float(p)))


def short_name(text: str, limit: int = 64) -> str:
    """pm-AMM market names are 1..64 bytes (UTF-8)."""
    out = text.strip()
    while len(out.encode("utf-8")) > limit:
        out = out[:-2].rstrip() + "…"
        if len(out.encode("utf-8")) <= limit:
            break
        out = out[:-1]
    return out or "WIP market"


def validate_draft(template: str, question: str, close_time: datetime, now: datetime,
                   independent_sources: int) -> list[str]:
    """Return a list of problems; empty means the draft may go to the approval queue."""
    problems: list[str] = []
    if template not in allowed_templates(independent_sources):
        problems.append(f"template {template} needs >= 2 independent sources")
    if not question.strip().endswith("?"):
        problems.append("question must end with '?'")
    if len(question) > 300:
        problems.append("question longer than 300 characters")
    if close_time - now < MIN_CLOSE:
        problems.append("deadline too soon")
    if close_time - now > MAX_CLOSE:
        problems.append("deadline more than a year away")
    if flags := ethics_flags(question):
        problems.append(f"ethics block: {', '.join(flags)}")
    return problems
