"""Golden-set evals for Claude drafting. Calls the live API: run with `uv run pytest -m evals`."""
import json
import os
from pathlib import Path

import pytest

from app.db import Article, Source, Story, utcnow
from app.drafting import analyze_with_model as analyze_with_claude

CASES = json.loads((Path(__file__).parent.parent / "evals" / "golden.json").read_text())


@pytest.mark.evals
@pytest.mark.parametrize("case", CASES, ids=[c["titles"][0][:40] for c in CASES])
def test_golden(case):
    if os.getenv("WIP_DISABLE_CLAUDE") == "1" and not os.getenv("ANTHROPIC_API_KEY"):
        pytest.skip("Claude not configured")
    story = Story(title=case["titles"][0], category="other")
    story.articles = [Article(url=f"https://{o}/{i}", title=t, summary="", outlet=o, published_at=utcnow(),
                              source=Source(handle=o, name=o)) for i, (t, o) in enumerate(zip(case["titles"], case["outlets"]))]
    out = analyze_with_claude(story, utcnow())
    exp = case["expect"]
    worthy = out.market_worthy and not out.ethics_flags and len(out.drafts) > 0
    assert worthy == exp["market_worthy"], out.reasons
    if "stage" in exp:
        assert out.stage == exp["stage"]
    if "templates_subset" in exp and worthy:
        assert {d.template for d in out.drafts} <= set(exp["templates_subset"])
