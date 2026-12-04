"""Model calls. Two backends behind the same two functions, parse() and research():

- "openai": any OpenAI-compatible chat endpoint (free: Gemini free tier, Groq, OpenRouter :free, local Ollama).
  research() uses the free Google News RSS search instead of a paid web-search tool.
- "claude": the Anthropic API (paid, optional) with structured outputs and server-side web search.

Every answer is validated against a Pydantic model, whichever backend produced it.
"""
import json
import logging
import re
from urllib.parse import quote_plus

import feedparser
import httpx
from pydantic import ValidationError

from .config import CLAUDE_MODEL, LLM_API_KEY, LLM_BASE_URL, LLM_MODEL, ROOT, llm_provider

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
    if llm_provider() == "openai":
        return _openai_parse(prompt, output_model, max_tokens=max_tokens)
    return _claude_parse(prompt, output_model, effort=effort, max_tokens=max_tokens)


def research(prompt: str, *, query: str = "", max_searches: int = 5) -> tuple[str, list[str]]:
    if llm_provider() == "openai":
        return news_search(query or prompt[:200])
    return _claude_research(prompt, max_searches=max_searches)


# ---------- free backend: OpenAI-compatible chat completions ----------

def _extract_json(text: str) -> str:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    if fence:
        text = fence.group(1).strip()
    start = min((i for i in (text.find("{"), text.find("[")) if i >= 0), default=0)
    return text[start:]


def _chat(messages: list[dict], max_tokens: int, json_mode: bool) -> str:
    headers = {"Content-Type": "application/json"}
    if LLM_API_KEY:
        headers["Authorization"] = f"Bearer {LLM_API_KEY}"
    body = {"model": LLM_MODEL, "messages": messages, "max_tokens": max_tokens, "temperature": 0.2}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    r = httpx.post(f"{LLM_BASE_URL}/chat/completions", headers=headers, json=body, timeout=120)
    if r.status_code == 400 and json_mode:      # some free endpoints reject response_format; the prompt asks for JSON anyway
        return _chat(messages, max_tokens, json_mode=False)
    r.raise_for_status()
    choice = r.json()["choices"][0]
    if choice.get("finish_reason") == "content_filter":
        raise RefusedError("content_filter")
    return choice["message"].get("content") or ""


def _openai_parse(prompt: str, output_model, *, max_tokens: int):
    schema = json.dumps(output_model.model_json_schema())
    messages = [
        {"role": "system", "content": "Reply with ONE JSON object and nothing else. It must validate against this "
                                      f"JSON Schema:\n{schema}"},
        {"role": "user", "content": prompt},
    ]
    last_error = ""
    for _ in range(2):          # one repair attempt with the validation error
        text = _chat(messages, max_tokens, json_mode=True)
        try:
            return output_model.model_validate_json(_extract_json(text))
        except (ValidationError, ValueError) as exc:
            last_error = str(exc)[:1500]
            messages += [{"role": "assistant", "content": text},
                         {"role": "user", "content": f"That JSON did not validate:\n{last_error}\nReturn the corrected JSON only."}]
    raise RuntimeError(f"model output did not validate: {last_error}")


def news_search(query: str, limit: int = 8) -> tuple[str, list[str]]:
    """Free research: Google News RSS search (no key). Returns (notes, urls)."""
    url = f"https://news.google.com/rss/search?q={quote_plus(query)}&hl=en-US&gl=US&ceid=US:en"
    try:
        resp = httpx.get(url, timeout=20, follow_redirects=True, headers={"User-Agent": "wip-market/0.1"})
        resp.raise_for_status()
        feed = feedparser.parse(resp.content)
    except httpx.HTTPError as exc:
        log.warning("news search failed: %s", exc)
        return "", []
    notes, urls = [], []
    for e in feed.entries[:limit]:
        src = getattr(getattr(e, "source", None), "title", "") or ""
        notes.append(f"- [{e.get('published', '')}] {src}: {e.get('title', '')}\n  {e.get('link', '')}")
        urls.append(e.get("link", ""))
    return "\n".join(notes), [u for u in urls if u]


# ---------- paid backend: Claude (optional) ----------

def _claude_parse(prompt: str, output_model, *, effort: str = "low", max_tokens: int = 8000):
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


def _claude_research(prompt: str, *, max_searches: int = 5) -> tuple[str, list[str]]:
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
