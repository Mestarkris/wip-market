"""Claude calls. All JSON comes back through structured outputs validated against Pydantic models."""
import logging
from pathlib import Path

from .config import CLAUDE_MODEL, ROOT

log = logging.getLogger("wip.llm")
FALLBACK_BETA = "server-side-fallback-2026-07-01"
_client = None  # anthropic.Anthropic, imported lazily (the SDK is slow to import)


def client():
    global _client
    if _client is None:
        import anthropic

        _client = anthropic.Anthropic()
    return _client


def load_prompt(name: str) -> tuple[str, str]:
    """Return (template, version) from prompts/<name>.md; the version is in the first-line comment."""
    text = (ROOT / "prompts" / f"{name}.md").read_text()
    first = text.splitlines()[0]
    version = first.split("version:")[1].split("-->")[0].strip() if "version:" in first else name
    return text, version


class RefusedError(RuntimeError):
    pass


def parse(prompt: str, output_model, *, effort: str = "low", max_tokens: int = 8000):
    """One structured-output call with server-side refusal fallback. Raises RefusedError on refusal."""
    resp = client().beta.messages.parse(
        model=CLAUDE_MODEL,
        max_tokens=max_tokens,
        betas=[FALLBACK_BETA],
        fallbacks="default",
        output_config={"effort": effort},
        output_format=output_model,
        messages=[{"role": "user", "content": prompt}],
    )
    if resp.stop_reason == "refusal":
        raise RefusedError(str(getattr(resp, "stop_details", "")))
    if resp.parsed_output is None:
        raise RuntimeError(f"no parsed output (stop_reason={resp.stop_reason})")
    return resp.parsed_output


def research(prompt: str, *, max_searches: int = 5) -> tuple[str, list[str]]:
    """Free-form research with the server-side web search tool. Returns (text, cited/visited URLs)."""
    messages = [{"role": "user", "content": prompt}]
    tools = [{"type": "web_search_20260209", "name": "web_search", "max_uses": max_searches}]
    text_parts: list[str] = []
    urls: list[str] = []
    for _ in range(4):  # handle pause_turn continuations
        resp = client().beta.messages.create(
            model=CLAUDE_MODEL, max_tokens=16000, betas=[FALLBACK_BETA], fallbacks="default",
            output_config={"effort": "high"}, tools=tools, messages=messages,
        )
        if resp.stop_reason == "refusal":
            raise RefusedError(str(getattr(resp, "stop_details", "")))
        for block in resp.content:
            if block.type == "text":
                text_parts.append(block.text)
                for c in getattr(block, "citations", None) or []:
                    if getattr(c, "url", None):
                        urls.append(c.url)
            elif block.type == "web_search_tool_result" and isinstance(block.content, list):
                urls.extend(r.url for r in block.content if getattr(r, "url", None))
        if resp.stop_reason != "pause_turn":
            break
        messages = messages + [{"role": "assistant", "content": resp.content}]
    return "\n".join(text_parts), list(dict.fromkeys(urls))
