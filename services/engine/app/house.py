"""House questions: odds on fresh stories, backed by the house wallet, built from each story's own people,
teams, companies and coins, and settled automatically from free public data.

On-chain pm-AMM markets cost SOL to open, so only a few can exist at once. House questions cost nothing to open:
the house quotes fixed odds, takes the stake in test USDC (same flow as combos) and pays winners automatically.

Builders, tried in order; a story gets at most two questions and never the same kind twice:
  match     sports story -> the team's next game: home / draw / away, DraftKings line (ESPN final score)
  goals     same game -> total goals/points over or under the bookmaker's line     (ESPN final score)
  stock     company story -> next close in three bands around the last close     (Yahoo + Nasdaq close)
  coin      crypto story -> price in three bands, 24h out                         (Coinbase + Kraken + CoinGecko)
  fx        story about a country's economy -> its currency's ECB rate next fix    (ECB + Frankfurter)
  weather   story set in a big city -> tomorrow's high temperature in three bands   (Open-Meteo)
  race      two or more people/things in the story -> who gets the most readers  (Wikipedia pageviews, free play)
  bands     the story's main subject -> readers tomorrow in three bands          (Wikipedia pageviews, free play)
  duel      one subject -> head-to-head with the subject of another story        (Wikipedia pageviews, free play)

Every question is stamped with its cost to cheat and the hash of its settlement recipe (see integrity.py).
Money questions open only when cheating would cost at least 1,000 times the largest payout; Wikipedia
questions are free play because anyone can add page views.
"""
import logging
import math
import re
import threading
from collections import Counter
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from . import integrity, oracle, prices
from . import signals as S
from .db import Market, Story, StoryEvent, utcnow
from .rules import short_name

log = logging.getLogger("wip.house")
ORIGIN = "house"
VERSION = "house@v2"
FRESH_HOURS = 36          # stories touched this recently get house questions
MAX_STORIES = 60          # at most this many stories with open house questions at once
PER_CYCLE = 12            # lookups are slow-ish free APIs, so open a few stories per news cycle
MIN_PER_CATEGORY = 6      # every section of the news keeps this many open stories, even when the cap is full
MIN_READERS = 400         # a Wikipedia page needs this many daily readers to be worth a question
_lock = threading.Lock()           # the worker and the admin 'run now' button must not open the same story twice
_tried: dict[int, datetime] = {}   # story id -> updated_at when we last found nothing to ask


def is_house(m: Market) -> bool:
    return m.origin == ORIGIN


def _k(n: float) -> str:
    return f"{n / 1000:.1f}k".replace(".0k", "k") if n >= 1000 else f"{n:.0f}"


def _nice(n: float) -> int:
    """Round to two significant figures: 4,372 -> 4,400."""
    if n < 100:
        return max(10, int(round(n, -1)))
    step = 10 ** (int(math.log10(n)) - 1)
    return int(round(n / step) * step)


def _usd(x: float) -> str:
    return f"${x:,.2f}" if x < 1000 else f"${x:,.0f}"


def _name(page: str) -> str:
    """'Amazon (company)' -> 'Amazon' for display; the spec keeps the exact page title."""
    name = re.sub(r" \([^)]*\)$", "", page)
    name = re.sub(r" women's national (association )?football team$", " women", name)
    name = re.sub(r" (men's )?national (association )?football team$", "", name)
    return re.sub(r" (F\.C\.|A\.F\.C\.|FC)$", "", name)


def _norm(ps: list[float]) -> list[float]:
    ps = [max(0.04, p) for p in ps]
    t = sum(ps)
    return [round(p / t, 4) for p in ps]


def _group(story: Story, kind: str, title: str, close: datetime, rules: str, options: list[tuple[str, str, float]]) -> list[Market]:
    """One binary market per option; the option whose spec matches the data wins, the rest lose."""
    out = []
    for (label, spec, p) in options:
        q = f"{title} ({label})"
        out.append(Market(story_id=story.id, template=kind, question=q[:300], short_name=short_name(q), rules_text=rules,
                          resolution_source=spec, close_time=close, initial_probability=p,
                          probability_method="house_line", status="live", origin=ORIGIN, prompt_version=VERSION,
                          group_title=title[:300], option_label=label[:120]))
    return out


# ---------- builders: each returns markets for one question, or None ----------
def _game(story: Story, ctx: dict):
    if "game" not in ctx:
        ctx["game"] = S.find_fixture(S.candidates(story.title) + S.candidates(ctx["summary"])) \
            if story.category == "sports" else None
    return ctx["game"]


def build_match(story: Story, ctx: dict) -> list[Market] | None:
    hit = _game(story, ctx)
    if not hit:
        return None
    f, _ = hit
    soccer = f["league"].startswith("soccer/")
    ph, pd, pa = f["p"] or ((0.45, 0.27, 0.28) if soccer else (0.55, 0.0, 0.45))
    key = f"{f['league']}:{f['id']}:{f['at']:%Y%m%d}"
    opts = [(f["home"], f"game:{key}:home", ph)]
    if soccer:
        opts.append(("Draw", f"game:{key}:draw", pd or 0.27))
    opts.append((f["away"], f"game:{key}:away", pa))
    opts = [(lbl, spec, p) for (lbl, spec, _), p in zip(opts, _norm([o[2] for o in opts]))]
    title = f"{f['home_short']} v {f['away_short']}: who wins?"
    line = "Opening odds follow the DraftKings line on ESPN. " if f["p"] else ""
    rules = (f"{f['league_name'] or 'League'} game. Settled from the final score on ESPN ({S.game_url(f['league'], f['id'])}), "
             "cross-checked with TheSportsDB where it lists the game (a disagreement voids the question). "
             f"{line}Betting closes at kick-off. A postponed or abandoned game is void and stakes are returned.")
    return _group(story, "MATCH", title, f["at"], rules, opts)


def build_goals(story: Story, ctx: dict) -> list[Market] | None:
    hit = _game(story, ctx)
    if not hit or not hit[0]["total"]:
        return None
    f = hit[0]
    unit = "goals" if f["league"].startswith("soccer/") else "points"
    line, p_over = f["total"], f["p_over"] or 0.5
    key = f"{f['league']}:{f['id']}:{f['at']:%Y%m%d}"
    title = f"{f['home_short']} v {f['away_short']}: total {unit}"
    rules = (f"Adds both teams' final scores on ESPN ({S.game_url(f['league'], f['id'])}), cross-checked with TheSportsDB "
             "where it lists the game (a disagreement voids the question); the line is DraftKings' total. "
             "Betting closes at kick-off. A postponed or abandoned game is void and stakes are returned.")
    opts = [(f"Over {line:g}", f"goals:{key}:over:{line}", round(p_over, 4)),
            (f"Under {line:g}", f"goals:{key}:under:{line}", round(1 - p_over, 4))]
    return _group(story, "TOTAL", title, f["at"], rules, opts)


def build_stock(story: Story, ctx: dict) -> list[Market] | None:
    hit = S.detect_company(f"{story.title} {ctx['summary']}")
    if not hit:
        return None
    ticker, name = hit
    hist = S.closes(ticker)
    if len(hist) < 5:
        return None
    days = sorted(hist)
    last = hist[days[-1]]
    moves = [abs(hist[b] / hist[a] - 1) for a, b in zip(days, days[1:])]
    band = max(0.01, round(sorted(moves)[len(moves) // 2], 3))      # the stock's typical daily move
    d = utcnow().date() + timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    lo, hi = last * (1 - band), last * (1 + band)
    title = f"{name} close on {d:%a}"
    rules = (f"Settled from the official {d:%-d %b} close on Yahoo Finance and on Nasdaq, which must agree within 0.5% "
             "(otherwise the question is void and stakes are returned). Betting closes at the market open. "
             "If the market is shut that day the question is void.")
    opts = [(f"Below {_usd(lo)}", f"stock:{ticker}:{d}:0-{lo:.4f}", 0.27),
            (f"{_usd(lo)}–{_usd(hi)}", f"stock:{ticker}:{d}:{lo:.4f}-{hi:.4f}", 0.46),
            (f"Above {_usd(hi)}", f"stock:{ticker}:{d}:{hi:.4f}-1e12", 0.27)]
    return _group(story, "STOCK", title, datetime(d.year, d.month, d.day, 14, 30), rules, opts)


def build_coin(story: Story, ctx: dict) -> list[Market] | None:
    if story.category != "crypto":
        return None
    coin = prices.detect_coin(f"{story.title} {ctx['summary']}")
    if not coin:
        return None
    coin_id, ticker = coin
    reading, age = oracle.crypto_now(coin_id)
    if reading.value is None or age > integrity.STALE_SECS:
        return None
    spot = reading.value
    close = (utcnow() + timedelta(hours=24)).replace(minute=0, second=0, microsecond=0)
    lo, hi = spot * 0.98, spot * 1.02
    title = f"{ticker} price in 24h"
    rules = (f"Settled from the {ticker}/USD price at {close:%H:%M} UTC on {close:%-d %b}: the median of Coinbase and Kraken "
             "(the 1-minute candle that opens at the deadline) and CoinGecko (its nearest 5-minute point). The sources must "
             "agree within 0.5%, otherwise the question is void and stakes are returned. Odds follow the live price.")
    opts = [(f"Below {_usd(lo)}", f"coin:{coin_id}:0-{lo:.6f}", 0.3),
            (f"{_usd(lo)}–{_usd(hi)}", f"coin:{coin_id}:{lo:.6f}-{hi:.6f}", 0.4),
            (f"Above {_usd(hi)}", f"coin:{coin_id}:{hi:.6f}-1e12", 0.3)]
    return _group(story, "COIN", title, close, rules, opts)


# ---------- currency and weather: numbers nobody reading the news can move ----------
_CURRENCIES = [("GBP", "pound", r"\bpound|sterling|bank of england|\buk\b|britain|british"),
               ("USD", "dollar", r"\bfed\b|federal reserve|us economy|dollar|wall street|treasury"),
               ("JPY", "yen", r"\byen\b|japan|bank of japan"), ("CHF", "Swiss franc", r"swiss|switzerland"),
               ("CNY", "yuan", r"yuan|renminbi|china|chinese"), ("INR", "rupee", r"rupee|india|indian"),
               ("CAD", "Canadian dollar", r"canada|canadian"), ("AUD", "Australian dollar", r"australia"),
               ("TRY", "lira", r"\blira\b|turkey|turkish"), ("BRL", "real", r"brazil"), ("ZAR", "rand", r"\brand\b|south africa"),
               ("MXN", "peso", r"mexic"), ("KRW", "won", r"korea")]


def _next_business_day(d: date) -> date:
    d += timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def build_fx(story: Story, ctx: dict) -> list[Market] | None:
    if story.category not in ("economy", "business", "politics"):
        return None
    text = f"{story.title} {ctx['summary']}".lower()
    hit = next(((cur, name) for cur, name, pat in _CURRENCIES if re.search(pat, text)), None)
    if not hit:
        return None
    cur, name = hit
    last = oracle.fx_latest(cur)
    if not last:
        return None
    fixed_on, rate = last
    d = _next_business_day(max(fixed_on, utcnow().date()))
    lo, hi = rate * 0.996, rate * 1.004
    dp = 4 if rate < 10 else 2
    def f(x: float) -> str:
        return f"{x:,.{dp}f}"
    title = f"Euro in {name}s on {d:%a} (ECB rate)" if not name.endswith("s") else f"Euro in {name} on {d:%a} (ECB rate)"
    rules = (f"Settled from the European Central Bank's euro reference rate for {cur} on {d:%-d %b %Y}, published about "
             f"16:00 CET ({oracle.fx_urls(cur)[0]}), cross-checked against Frankfurter's copy. Last fix ({fixed_on:%-d %b}): "
             f"€1 = {f(rate)} {cur}. Betting closes at 00:00 UTC that day. No fix that day (a holiday) voids the question.")
    opts = [(f"Below {f(lo)}", f"fx:{cur}:{d}:0-{lo:.6f}", 0.22), (f"{f(lo)}–{f(hi)}", f"fx:{cur}:{d}:{lo:.6f}-{hi:.6f}", 0.56),
            (f"Above {f(hi)}", f"fx:{cur}:{d}:{hi:.6f}-1e12", 0.22)]
    return _group(story, "FX", title, datetime(d.year, d.month, d.day), rules, opts)


_CITIES = {"london": ("London", 51.51, -0.13), "paris": ("Paris", 48.86, 2.35), "new york": ("New York", 40.71, -74.01),
           "washington": ("Washington", 38.90, -77.04), "los angeles": ("Los Angeles", 34.05, -118.24),
           "chicago": ("Chicago", 41.88, -87.63), "miami": ("Miami", 25.76, -80.19), "berlin": ("Berlin", 52.52, 13.40),
           "madrid": ("Madrid", 40.42, -3.70), "rome": ("Rome", 41.90, 12.50), "moscow": ("Moscow", 55.76, 37.62),
           "kyiv": ("Kyiv", 50.45, 30.52), "tokyo": ("Tokyo", 35.68, 139.69), "beijing": ("Beijing", 39.90, 116.40),
           "hong kong": ("Hong Kong", 22.32, 114.17), "delhi": ("Delhi", 28.61, 77.21), "mumbai": ("Mumbai", 19.08, 72.88),
           "dubai": ("Dubai", 25.20, 55.27), "lagos": ("Lagos", 6.52, 3.38), "nairobi": ("Nairobi", -1.29, 36.82),
           "sydney": ("Sydney", -33.87, 151.21), "toronto": ("Toronto", 43.65, -79.38), "manchester": ("Manchester", 53.48, -2.24),
           "liverpool": ("Liverpool", 53.41, -2.98), "glasgow": ("Glasgow", 55.86, -4.25), "dublin": ("Dublin", 53.35, -6.26),
           "brussels": ("Brussels", 50.85, 4.35), "tehran": ("Tehran", 35.69, 51.39), "jerusalem": ("Jerusalem", 31.77, 35.21),
           "gaza": ("Gaza", 31.50, 34.47), "cairo": ("Cairo", 30.04, 31.24), "seoul": ("Seoul", 37.57, 126.98),
           "singapore": ("Singapore", 1.35, 103.82), "san francisco": ("San Francisco", 37.77, -122.42),
           "las vegas": ("Las Vegas", 36.17, -115.14), "johannesburg": ("Johannesburg", -26.20, 28.05)}


def build_weather(story: Story, ctx: dict) -> list[Market] | None:
    text = f"{story.title} {ctx['summary']}".lower()
    hit = next((v for k, v in _CITIES.items() if re.search(rf"\b{k}\b", text)), None)
    if not hit:
        return None
    city, lat, lon = hit
    d = utcnow().date() + timedelta(days=1)
    t = oracle.forecast_high(lat, lon, d)
    if t is None:
        return None
    lo, hi = round(t - 1.5, 1), round(t + 1.5, 1)
    title = f"{city} high on {d:%a}"
    rules = (f"The highest air temperature in {city} on {d:%-d %b %Y} (UTC day), from Open-Meteo's record of the day, which "
             f"blends the national weather services' models ({oracle.weather_url(lat, lon)}). Read after the day ends. "
             f"Forecast when the question opened: {t:.1f}°C. Betting closes at 00:00 UTC that day.")
    opts = [(f"Under {lo:g}°C", f"weather:{lat}:{lon}:{d}:-99~{lo}", 0.16), (f"{lo:g}–{hi:g}°C", f"weather:{lat}:{lon}:{d}:{lo}~{hi}", 0.68),
            (f"Over {hi:g}°C", f"weather:{lat}:{lon}:{d}:{hi}~99", 0.16)]
    return _group(story, "WEATHER", title, datetime(d.year, d.month, d.day), rules, opts)


_SPORTS = [("football", r"football|soccer|world cup|premier league|fa cup|goal"), ("cricket", r"cricket|test match|wicket"),
           ("rugby", r"rugby|try\b|tries\b"), ("tennis", r"tennis|wimbledon|atp|wta"), ("formula one", r"\bf1\b|formula 1|formula one|grand prix|pole"),
           ("golf", r"golf"), ("boxing", r"boxing|boxer"), ("basketball", r"nba|basketball")]


def _sport_hint(story: Story, ctx: dict) -> str:
    """Which sport a story is about, from its words and article URLs: 'women football', 'cricket'…"""
    text = " ".join([story.title, ctx["summary"]] + [a.url for a in story.articles[:3]]).lower()
    sport = next((name for name, pat in _SPORTS if re.search(pat, text)), "")
    women = re.search(r"\bwomen|lionesses|\bwsl\b|women's", text)
    return f"{'women ' if women and sport else ''}{sport}".strip()


def _subjects(story: Story, ctx: dict) -> list[tuple[str, dict[date, int]]]:
    if "subjects" not in ctx:
        subs = []
        sport = story.category == "sports"
        hint = _sport_hint(story, ctx) if sport else ""
        pages = S.entities(story.title, sport=sport, hint=hint)
        if not pages and ctx["summary"]:
            pages = S.entities(ctx["summary"][:200], sport=sport, hint=hint, max_lookups=6)
        for page in pages:
            views = S.daily_views(page)
            recent = [v for d, v in sorted(views.items())[-3:]]
            if recent and sum(recent) / len(recent) >= MIN_READERS:
                subs.append((page, views))
        ctx["subjects"] = subs
    return ctx["subjects"]


def _wiki_close(target: date) -> datetime:
    return datetime(target.year, target.month, target.day)     # betting closes as the counted day begins (UTC)


def _wiki_rules(pages: list[str], target: date) -> str:
    links = ", ".join(S.wiki_url(p) for p in pages)
    return (f"Counts readers of the English Wikipedia page{'s' if len(pages) > 1 else ''} on {target:%-d %b %Y} (UTC), "
            f"from Wikimedia's public pageview data (all devices, people only): {links}. Settles once Wikimedia "
            "publishes that day, usually within 24 hours.")


def build_race(story: Story, ctx: dict) -> list[Market] | None:
    subs = _subjects(story, ctx)[:3]
    if len(subs) < 2:
        return None
    target = utcnow().date() + timedelta(days=1)
    recent = [max(1, sorted(v.items())[-1][1]) for _, v in subs]
    share = [r / sum(recent) for r in recent]
    ps = _norm([0.75 * s + 0.25 / len(subs) for s in share])
    names = [p for p, _ in subs]
    title = f"Most read on Wikipedia, {target:%a}"
    pages = "|".join(names)
    opts = [(_name(n), f"wikirace:{target}:{pages}#{n}", p) for n, p in zip(names, ps)]
    return _group(story, "RACE", title, _wiki_close(target), _wiki_rules(names, target), opts)


def build_bands(story: Story, ctx: dict) -> list[Market] | None:
    subs = _subjects(story, ctx)
    if not subs:
        return None
    page, views = subs[0]
    vals = [v for _, v in sorted(views.items())]
    if len(vals) < 5:
        return None
    last = vals[-1]
    lo, hi = _nice(last * 0.7), _nice(last * 1.25)
    if hi <= lo:
        hi = lo + 10
    week = vals[-7:]
    below, above = sum(v < lo for v in week), sum(v > hi for v in week)
    ps = _norm([(below + 1) / (len(week) + 3), (len(week) - below - above + 1) / (len(week) + 3), (above + 1) / (len(week) + 3)])
    target = utcnow().date() + timedelta(days=1)
    title = f"{_name(page)}: Wikipedia readers {target:%a}"
    opts = [(f"Under {_k(lo)}", f"wiki:{target}:{page}#0-{lo - 1}", ps[0]),
            (f"{_k(lo)}–{_k(hi)}", f"wiki:{target}:{page}#{lo}-{hi}", ps[1]),
            (f"Over {_k(hi)}", f"wiki:{target}:{page}#{hi + 1}-999999999", ps[2])]
    return _group(story, "ATTENTION", title, _wiki_close(target), _wiki_rules([page], target), opts)


def build_duel(story: Story, ctx: dict) -> list[Market] | None:
    subs = _subjects(story, ctx)
    rival = ctx.get("rival")
    if not subs or not rival or rival[0] == subs[0][0]:
        return None
    (a, av), (b, bv) = subs[0], rival
    target = utcnow().date() + timedelta(days=1)
    la, lb = sorted(av.items())[-1][1], sorted(bv.items())[-1][1]
    pa = min(0.85, max(0.15, la / (la + lb)))
    title = f"More read on Wikipedia, {target:%a}"
    opts = [(_name(a), f"wikirace:{target}:{a}|{b}#{a}", round(pa, 4)), (_name(b), f"wikirace:{target}:{a}|{b}#{b}", round(1 - pa, 4))]
    return _group(story, "DUEL", title, _wiki_close(target), _wiki_rules([a, b], target), opts)


BUILDERS = [build_match, build_goals, build_stock, build_coin, build_fx, build_weather, build_race, build_bands, build_duel]


def open_for(story: Story, rival: tuple[str, dict] | None = None) -> tuple[list[Market], tuple[str, dict] | None]:
    """Up to two questions for this story, and its main subject (so a later story can duel against it)."""
    ctx = {"summary": next((a.summary for a in story.articles if a.summary), "")[:400], "rival": rival}
    out: list[Market] = []
    for build in BUILDERS:
        if len({m.group_title for m in out}) >= 2:
            break
        try:
            ms = build(story, ctx)
        except Exception as exc:          # one bad source never blocks the rest
            log.info("builder %s failed for story %s: %s", build.__name__, story.id, exc)
            ms = None
        if ms and not integrity.stamp(ms):
            log.info("skipped %s on story %s: too cheap to cheat (%s)", build.__name__, story.id, ms[0].cheat_label)
            ms = None
        if ms:
            out += ms
    return out, (ctx.get("subjects") or [None])[0]


def ensure_questions(db: Session, now: datetime | None = None) -> int:
    """Give fresh stories without an open house question their own questions. Returns stories opened."""
    if not _lock.acquire(blocking=False):
        return 0
    try:
        return _ensure(db, now or utcnow())
    finally:
        _lock.release()


def _ensure(db: Session, now: datetime) -> int:
    open_ids = set(db.scalars(select(Market.story_id).where(Market.origin == ORIGIN, Market.status == "live",
                                                            Market.prompt_version == VERSION, Market.close_time > now)).all())
    per_cat = Counter(db.scalars(select(Story.category).where(Story.id.in_(open_ids))).all()) if open_ids else Counter()
    room = MAX_STORIES - len(open_ids)
    stories = db.scalars(select(Story).where(Story.status == "active", Story.is_demo.is_(False),
                                             Story.updated_at >= now - timedelta(hours=FRESH_HOURS))
                         .order_by(Story.updated_at.desc()).options(selectinload(Story.articles))).all()
    # the least-covered sections go first (newest first within one), so a busy section never starves a quiet one
    stories = sorted(stories, key=lambda s: per_cat[s.category])
    opened = 0
    rivals: dict[str, tuple[str, dict]] = {}     # a duel pairs subjects from the same section of the news
    for s in stories:
        if opened >= PER_CYCLE:
            break
        short = per_cat[s.category] < MIN_PER_CATEGORY
        if (room <= 0 and not short) or s.id in open_ids or not s.articles or _tried.get(s.id) == s.updated_at:
            continue
        ms, sub = open_for(s, rivals.get(s.category))
        if sub:
            rivals[s.category] = sub
        if not ms:
            _tried[s.id] = s.updated_at
            continue
        db.add_all(ms)
        per_cat[s.category] += 1
        if not short:
            room -= 1
        groups = {m.group_title for m in ms}
        db.add(StoryEvent(story_id=s.id, kind="opened", text=f"{len(groups)} question{'s' if len(groups) > 1 else ''} opened"))
        opened += 1
    db.commit()
    if opened:
        log.info("opened house questions on %s stories", opened)
    return opened


# ---------- settlement ----------
def _in(x: float, rng: str) -> bool:
    lo, hi = rng.split("-", 1)
    return float(lo) <= x <= float(hi)


def outcome(m: Market) -> tuple[str, str, list[str]] | None | str:
    """('yes'|'no', reasoning, evidence) once the data is in; None while waiting; 'void' if it never will be."""
    spec = m.resolution_source or ""
    kind, _, rest = spec.partition(":")
    late = utcnow() - m.close_time > timedelta(days=4)
    if kind in ("game", "goals"):
        league, event_id, day, pick = rest.split(":", 3)
        res = S.game_result(league, event_id, day)
        if not res:
            return "void" if late else None
        if res.get("void"):
            return "void"
        h, a = res["home"], res["away"]
        url = [S.game_url(league, event_id)]
        if league.startswith("soccer/") and res.get("home_name"):
            second = oracle.sportsdb_score(datetime.strptime(day, "%Y%m%d").date(), res["home_name"], res["away_name"])
            if second and second != (h, a):
                return "void"              # two scoreboards disagree: nobody wins on a disputed score
            if second:
                url.append("https://www.thesportsdb.com")
        if kind == "game":
            winner = "home" if h > a else "away" if a > h else "draw"
            return ("yes" if winner == pick else "no", f"Final score {h}–{a}.", url)
        side, line = pick.split(":")
        if h + a == float(line):
            return "void"                  # landed exactly on the line: a push, stakes back
        over = h + a > float(line)
        return ("yes" if over == (side == "over") else "no", f"Final score {h}–{a}, {h + a} in total.", url)
    if kind == "stock":
        ticker, day, rng = rest.split(":")
        d = date.fromisoformat(day)
        if utcnow() < datetime(d.year, d.month, d.day, 21, 30):
            return None
        r = oracle.stock_close(ticker, d)
        if r.status == "disagree":
            return "void"
        if r.value is None:
            return "void" if utcnow().date() - d > timedelta(days=2) else None
        return ("yes" if _in(r.value, rng) else "no", f"{ticker} closed on {d:%-d %b}: {r.text(_usd)}.", r.urls)
    if kind == "coin":
        coin_id, rng = rest.split(":")
        r = oracle.crypto_at(coin_id, m.close_time)
        if r.status == "disagree":
            return "void"
        if r.value is None:
            return "void" if late else None
        return ("yes" if _in(r.value, rng) else "no", f"Price at {m.close_time:%H:%M} UTC: {r.text(_usd)}.", r.urls)
    if kind == "fx":
        cur, day, rng = rest.split(":")
        d = date.fromisoformat(day)
        if utcnow() < datetime(d.year, d.month, d.day, 15, 30):
            return None
        r = oracle.fx_rate(cur, d)
        if r.status == "disagree":
            return "void"
        if r.value is None:
            return "void" if utcnow().date() - d > timedelta(days=3) else None
        return ("yes" if _in(r.value, rng) else "no", f"ECB rate on {d:%-d %b}: €1 = {r.text(lambda x: f'{x:,.4f}')} {cur}.", r.urls)
    if kind == "weather":
        lat, lon, day, rng = rest.split(":", 3)
        d = date.fromisoformat(day)
        r = oracle.observed_high(float(lat), float(lon), d)
        if r.value is None:
            return "void" if utcnow().date() - d > timedelta(days=4) else None
        lo, hi = rng.split("~")             # "~" separates the band, since temperatures can be negative
        return ("yes" if float(lo) <= r.value <= float(hi) else "no", f"High on {d:%-d %b}: {r.value:.1f}°C.", r.urls)
    if kind in ("wiki", "wikirace"):
        day, tail = rest.split(":", 1)
        pages, pick = tail.rsplit("#", 1)
        d = date.fromisoformat(day)
        if kind == "wiki":
            v = S.views_on(pages, d)
            if v is None:
                return "void" if late else None
            return ("yes" if _in(v, pick) else "no", f"{pages} had {v:,} readers on {d:%-d %b}.", [S.wiki_url(pages)])
        counts = {p: S.views_on(p, d) for p in pages.split("|")}
        if any(v is None for v in counts.values()):
            return "void" if late else None
        top = max(counts, key=lambda p: (counts[p], p))
        text = ", ".join(f"{p} {v:,}" for p, v in counts.items())
        return ("yes" if pick == top else "no", f"Readers on {d:%-d %b}: {text}.", [S.wiki_url(p) for p in counts])
    if kind == "flash":
        from .extras import flash_outcome
        return flash_outcome(m)
    if spec.startswith("outlets:"):       # v1 questions still open from before
        lo, hi = map(int, spec.removeprefix("outlets:").split("-"))
        n = len({a.outlet for a in m.story.articles if a.published_at <= m.close_time})
        return ("yes" if lo <= n <= hi else "no", f"{n} outlets carried this story by the deadline.", [])
    return None


def propose_house(db: Session, m: Market) -> bool:
    res = outcome(m)
    if res is None:
        return False
    if res == "void":
        m.status = "voided"
        db.add(StoryEvent(story_id=m.story_id, kind="voided", text=f"Void, stakes returned: “{m.question}”"))
        db.commit()
        return True
    side, why, evidence = res
    from .resolver import propose
    r = propose(db, m, side, 0.99, evidence, why, "house-resolver")
    if m.template == "FLASH":
        # price data leaves nothing to argue about: a one-minute window keeps 15-minute bets paying fast
        quick = utcnow() + timedelta(seconds=60)
        for mk in [m] + db.scalars(select(Market).where(Market.story_id == m.story_id, Market.group_title == m.group_title,
                                                        Market.id != m.id)).all():
            if mk.resolution and not mk.resolution.final:
                mk.resolution.dispute_until = min(mk.resolution.dispute_until, quick)
        db.commit()
    return r is not None
