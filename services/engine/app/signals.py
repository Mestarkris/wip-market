"""Free, keyless real-world data that gives each story its own question and settles it:

* Wikipedia: who the story is about (page lookup) and how many people read about them (daily pageviews)
* ESPN's public scoreboard: a team's next game, the bookmaker line on it, and the final score
* Yahoo Finance chart data: a company's daily closing price

Every call is cached and fails soft (returns None), so a slow or missing source only means fewer questions.
"""
import logging
import re
import time
from datetime import date, datetime, timedelta, timezone
from urllib.parse import quote

import httpx

from .config import OFFLINE

log = logging.getLogger("wip.signals")
UA = {"User-Agent": "wip-market/0.1 (+https://github.com/mestarkris/wip-market; devnet demo)"}
_cache: dict[str, tuple[float, object]] = {}


def _get(url: str, ttl: float = 900, **kw):
    """GET JSON with a cache. Throttled (429) or failing sources are retried twice, and a miss is only cached
    for a minute so the next cycle tries again."""
    if OFFLINE:
        return None
    hit = _cache.get(url)
    if hit and time.time() < hit[0]:
        return hit[1]
    data, keep = None, 60
    for attempt in range(3):
        try:
            r = httpx.get(url, timeout=12, headers=UA, follow_redirects=True, **kw)
        except httpx.HTTPError as exc:
            log.info("fetch failed %s: %s", url[:120], exc)
            time.sleep(1 + attempt)
            continue
        if r.status_code in (429, 500, 502, 503, 504):
            time.sleep(2 + 2 * attempt)
            continue
        try:
            data, keep = (r.json() if r.status_code == 200 else None), ttl
        except ValueError:
            data, keep = None, ttl
        break
    time.sleep(0.2)            # be polite to free APIs
    _cache[url] = (time.time() + keep, data)
    return data


# ---------- who a headline is about ----------
_STOP = {
    "the", "a", "an", "how", "why", "what", "who", "when", "where", "this", "these", "here", "watch", "live",
    "first", "second", "third", "former", "new", "news", "us", "u.s.", "uk", "eu", "un", "ceo", "ai", "tv", "fa",
    "cup", "league", "premiership", "president", "prime", "minister", "government", "report", "review", "exclusive",
    "breaking", "update", "analysis", "opinion", "after", "before", "with", "from", "for", "and", "but", "inside",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "march",
    "april", "may", "june", "july", "august", "september", "october", "november", "december", "one", "two",
    "eight", "nightmare", "lethargic", "tired", "buy", "if", "is", "are", "it", "its", "his", "her", "their",
}


def candidates(title: str) -> list[str]:
    """Runs of capitalised words, longest first: 'Trump renames California forest after John Wayne'
    -> ['John Wayne', 'Trump', 'California']."""
    t = re.sub(r"[‘’“”\"«»:;,!?()\[\]|]", " ", title)
    t = re.sub(r"['’]s\b", "", t)
    runs, cur = [], []
    for w in t.split():
        clean = w.strip(".-")
        if clean[:1].isupper() and clean.lower() not in _STOP:
            cur.append(clean)
        else:
            if cur:
                runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    out: list[str] = []
    for r in runs:
        for name in ([" ".join(r[:4])] if len(r) > 1 else []) + ([r[0]] if len(r) == 1 and len(r[0]) >= 4 else []):
            if name not in out:
                out.append(name)
    return sorted(out, key=lambda n: -len(n.split()))[:4]


_SPORTY = re.compile(r"football|soccer|rugby|cricket|tennis|golf|basketball|baseball|hockey|racing|driver|boxer|"
                     r"athlete|club|player|team|olympic|cyclist|snooker|darts|jockey|coach|manager|sport", re.I)


def wiki_page(name: str, sport: bool = False) -> str | None:
    """The canonical English Wikipedia title for a name, or None for misses and disambiguation pages.
    For sports stories the page must be about sport, so 'Gloucester' the city is skipped."""
    d = _get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{quote(name.replace(' ', '_'), safe='')}", ttl=86400)
    if not isinstance(d, dict) or d.get("type") != "standard":
        return None
    desc = d.get("description") or ""
    if sport and not _SPORTY.search(f"{desc} {d.get('extract', '')[:300]}"):
        return None
    if not sport and re.search(r"football club|soccer club|rugby (union |league )?club", desc, re.I):
        return None                       # 'New York City UPS' is not about York City F.C.
    if not _specific(desc) or re.match(r"(Marketing|List|History|Timeline|Outline) of ", d.get("title", "")):
        return None
    return d.get("title")


def _specific(desc: str) -> bool:
    """People, teams, places and works have specific descriptions ('American actress (born 1965)', '2022 film',
    'U.S. state'); concepts do not ('Visual art consisting of moving images')."""
    words = desc.split()
    return bool(words) and (any(ch.isdigit() for ch in desc) or any(w[:1].isupper() for w in words[1:])
                            or re.search(r"\b(team|club|player|footballer|cricketer|band|singer|actor|actress)\b", desc) is not None
                            or words[0] in {"American", "British", "English", "French", "German", "Indian", "Canadian",
                                            "Australian", "Scottish", "Irish", "Welsh", "Spanish", "Italian", "Chinese",
                                            "Japanese", "Russian", "Israeli", "Iranian", "Nigerian", "Brazilian", "Mexican",
                                            "Ukrainian", "Korean", "South", "North", "U.S.", "UK"})


def daily_views(page: str, days: int = 14, end: date | None = None) -> dict[date, int]:
    end = end or (datetime.now(timezone.utc).date() - timedelta(days=1))
    start = end - timedelta(days=days - 1)
    d = _get("https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/"
             f"{quote(page.replace(' ', '_'), safe='')}/daily/{start:%Y%m%d}00/{end:%Y%m%d}00", ttl=3600)
    out: dict[date, int] = {}
    for it in (d or {}).get("items", []):
        out[datetime.strptime(it["timestamp"][:8], "%Y%m%d").date()] = int(it["views"])
    return out


def views_on(page: str, day: date) -> int | None:
    """Readers on one day, or None until Wikimedia has published that day (usually within a day)."""
    return daily_views(page, days=1, end=day).get(day)


def search_page(word: str, sport: bool = False, anchor: str = "") -> str | None:
    """Top Wikipedia hit for a single word ('Trump' -> 'Donald Trump'), kept only if its title contains the word."""
    d = _get(f"https://en.wikipedia.org/w/rest.php/v1/search/page?q={quote(word)}&limit=1", ttl=86400)
    pages = (d or {}).get("pages") or []
    key = (anchor or word).lower()
    if pages and key in pages[0]["title"].lower().replace("'s", "").split() and not pages[0]["title"].startswith("$"):
        return wiki_page(pages[0]["title"], sport)
    return None


def entities(title: str, limit: int = 3, max_lookups: int = 10, sport: bool = False, hint: str = "") -> list[str]:
    """Wikipedia pages a headline is about. Tries the longest word windows of each capitalised run first, so
    'Viola Davis Exits Paramount+ Series' finds 'Viola Davis' and 'Paramount+'."""
    found: list[str] = []
    lookups = 0
    t = re.sub(r"[‘’“”\"«»:;,!?()\[\]|]", " ", title)
    t = re.sub(r"['’]s\b", "", t)
    runs, cur = [], []
    for w in t.split():
        clean = w.strip(".-")
        if clean[:1].isupper() and clean.lower() not in _STOP:
            cur.append(clean)
        else:
            runs.append(cur) if cur else None
            cur = []
    if cur:
        runs.append(cur)
    for run in sorted(runs, key=len, reverse=True):
        i = 0
        while i < len(run) and len(found) < limit and lookups < max_lookups:
            for size in range(min(3, len(run) - i), 0, -1):
                name = " ".join(run[i:i + size])
                if size == 1 and len(name) < 4:
                    continue
                lookups += 1
                page = wiki_page(name, sport) if size > 1 else (search_page(name, sport) or wiki_page(name, sport))
                if not page and sport and hint and lookups < max_lookups:
                    # 'England' alone is the country; 'England women football' finds the national team
                    lookups += 1
                    page = search_page(f"{name} {hint}", sport, anchor=name)
                if page and page not in found:
                    found.append(page)
                    i += size
                    break
            else:
                i += 1
    return found


def wiki_url(page: str) -> str:
    return f"https://en.wikipedia.org/wiki/{quote(page.replace(' ', '_'))}"


# ---------- sport (ESPN's public scoreboard: fixtures, final scores and DraftKings lines) ----------
ESPN = "https://site.api.espn.com/apis/site/v2/sports"
LEAGUES = ["soccer/eng.1", "soccer/eng.2", "soccer/eng.3", "soccer/eng.fa", "soccer/eng.league_cup", "soccer/sco.1",
           "soccer/esp.1", "soccer/ita.1", "soccer/ger.1", "soccer/fra.1", "soccer/uefa.champions",
           "soccer/uefa.europa", "basketball/nba", "football/nfl"]


def _ml(odds: str | None) -> float | None:
    """American odds -> implied probability: '+135' -> 0.426, '-120' -> 0.545."""
    try:
        n = float(str(odds).replace("+", ""))
    except (TypeError, ValueError):
        return None
    if n == 0:
        return None
    return 100 / (n + 100) if n > 0 else -n / (-n + 100)


def _fixture(league: str, e: dict) -> dict | None:
    c = (e.get("competitions") or [{}])[0]
    teams = {x.get("homeAway"): x for x in c.get("competitors", [])}
    if "home" not in teams or "away" not in teams:
        return None
    names = lambda t: {n.lower() for n in (t["team"].get("displayName"), t["team"].get("shortDisplayName"),
                                          t["team"].get("location"), t["team"].get("name")) if n}
    f = {"league": league, "id": e["id"], "at": datetime.fromisoformat(e["date"].replace("Z", "+00:00")).replace(tzinfo=None),
         "league_name": "", "home": teams["home"]["team"]["displayName"], "away": teams["away"]["team"]["displayName"],
         "home_short": teams["home"]["team"].get("shortDisplayName") or teams["home"]["team"]["displayName"],
         "away_short": teams["away"]["team"].get("shortDisplayName") or teams["away"]["team"]["displayName"],
         "home_names": names(teams["home"]), "away_names": names(teams["away"]),
         "state": e.get("status", {}).get("type", {}).get("state"), "detail": e.get("status", {}).get("type", {}).get("name", ""),
         "completed": e.get("status", {}).get("type", {}).get("completed", False),
         "score": (teams["home"].get("score"), teams["away"].get("score")), "p": None, "total": None, "p_over": None}
    odds = (c.get("odds") or [None])[0] or {}
    ml = odds.get("moneyline") or {}
    ph = _ml(((ml.get("home") or {}).get("close") or {}).get("odds"))
    pa = _ml(((ml.get("away") or {}).get("close") or {}).get("odds"))
    pd = _ml((odds.get("drawOdds") or {}).get("moneyLine"))
    if ph and pa:
        f["p"] = (ph, pd or 0.0, pa)
    if odds.get("overUnder"):
        f["total"] = float(odds["overUnder"])
        tot = odds.get("total") or {}
        po = _ml(((tot.get("over") or {}).get("close") or {}).get("odds"))
        pu = _ml(((tot.get("under") or {}).get("close") or {}).get("odds"))
        if po and pu:
            f["p_over"] = po / (po + pu)
    return f


def fixtures(days: int = 7) -> list[dict]:
    """Upcoming games in the big leagues over the next few days."""
    today = datetime.now(timezone.utc).date()
    out = []
    for league in LEAGUES:
        for i in range(days):
            d = today + timedelta(days=i)
            data = _get(f"{ESPN}/{league}/scoreboard?dates={d:%Y%m%d}", ttl=3600)
            for e in (data or {}).get("events", []):
                f = _fixture(league, e)
                if f and f["state"] == "pre":
                    f["league_name"] = ((data.get("leagues") or [{}])[0]).get("name", "")
                    out.append(f)
    return out


def find_fixture(names: list[str], within_hours: int = 168) -> tuple[dict, str] | None:
    """The first upcoming game for a team named in the story, and which name matched."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    games = sorted(fixtures(), key=lambda f: f["at"])
    for n in names:
        low = n.lower()
        if len(low) < 4:
            continue
        for f in games:
            if not (now + timedelta(minutes=30) < f["at"] < now + timedelta(hours=within_hours)):
                continue
            pool = f["home_names"] | f["away_names"]
            if low in pool or any(x.startswith(low + " ") for x in pool):
                return f, n
    return None


def game_result(league: str, event_id: str, day: str) -> dict | None:
    """The finished game (scores as ints), {'void': True} if postponed/cancelled, or None if not over yet."""
    data = _get(f"{ESPN}/{league}/scoreboard?dates={day}", ttl=600)
    for e in (data or {}).get("events", []):
        if e["id"] != event_id:
            continue
        f = _fixture(league, e)
        if not f:
            return None
        if re.search(r"POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT", f["detail"]):
            return {"void": True}
        if f["completed"]:
            return {"home": int(f["score"][0]), "away": int(f["score"][1]), "home_name": f["home"], "away_name": f["away"]}
    return None


def game_url(league: str, event_id: str) -> str:
    sport = league.split("/")[0]
    return f"https://www.espn.com/{sport}/match/_/gameId/{event_id}" if sport == "soccer" else f"https://www.espn.com/{sport}/game/_/gameId/{event_id}"


# ---------- stocks ----------
TICKERS = {
    "apple": ("AAPL", "Apple"), "microsoft": ("MSFT", "Microsoft"), "google": ("GOOGL", "Alphabet"),
    "alphabet": ("GOOGL", "Alphabet"), "amazon": ("AMZN", "Amazon"), "meta": ("META", "Meta"),
    "facebook": ("META", "Meta"), "tesla": ("TSLA", "Tesla"), "nvidia": ("NVDA", "Nvidia"), "netflix": ("NFLX", "Netflix"),
    "disney": ("DIS", "Disney"), "intel": ("INTC", "Intel"), "amd": ("AMD", "AMD"), "ibm": ("IBM", "IBM"),
    "oracle": ("ORCL", "Oracle"), "salesforce": ("CRM", "Salesforce"), "uber": ("UBER", "Uber"), "boeing": ("BA", "Boeing"),
    "nike": ("NKE", "Nike"), "walmart": ("WMT", "Walmart"), "jpmorgan": ("JPM", "JPMorgan"), "goldman": ("GS", "Goldman Sachs"),
    "pfizer": ("PFE", "Pfizer"), "coca-cola": ("KO", "Coca-Cola"), "pepsico": ("PEP", "PepsiCo"), "mcdonald": ("MCD", "McDonald's"),
    "starbucks": ("SBUX", "Starbucks"), "ford": ("F", "Ford"), "spotify": ("SPOT", "Spotify"), "shopify": ("SHOP", "Shopify"),
    "paypal": ("PYPL", "PayPal"), "coinbase": ("COIN", "Coinbase"), "palantir": ("PLTR", "Palantir"), "broadcom": ("AVGO", "Broadcom"),
    "qualcomm": ("QCOM", "Qualcomm"), "sony": ("SONY", "Sony"), "toyota": ("TM", "Toyota"), "airbnb": ("ABNB", "Airbnb"),
    "snap": ("SNAP", "Snap"), "pinterest": ("PINS", "Pinterest"), "paramount": ("PSKY", "Paramount"), "comcast": ("CMCSA", "Comcast"),
    "visa": ("V", "Visa"), "mastercard": ("MA", "Mastercard"), "exxon": ("XOM", "Exxon"), "chevron": ("CVX", "Chevron"),
    "robinhood": ("HOOD", "Robinhood"), "tsmc": ("TSM", "TSMC"), "alibaba": ("BABA", "Alibaba"), "rivian": ("RIVN", "Rivian"),
    "astrazeneca": ("AZN", "AstraZeneca"), "hsbc": ("HSBC", "HSBC"), "bp": ("BP", "BP"), "shell": ("SHEL", "Shell"),
    "warner": ("WBD", "Warner Bros. Discovery"), "strategy": ("MSTR", "Strategy"), "microstrategy": ("MSTR", "Strategy"),
}


def detect_company(text: str) -> tuple[str, str] | None:
    for w in re.findall(r"[a-z][a-z\-]+", text.lower()):
        if w in TICKERS:
            return TICKERS[w]
    return None


def closes(ticker: str) -> dict[date, float]:
    d = _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?range=1mo&interval=1d", ttl=1800)
    try:
        res = d["chart"]["result"][0]
        out = {}
        for ts, c in zip(res["timestamp"], res["indicators"]["quote"][0]["close"]):
            if c is not None:
                out[datetime.fromtimestamp(ts, timezone.utc).date()] = float(c)
        return out
    except (TypeError, KeyError, IndexError):
        return {}


def stock_url(ticker: str) -> str:
    return f"https://finance.yahoo.com/quote/{ticker}"
