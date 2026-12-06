"""Runtime configuration, read from environment variables (see ../../.env.example)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_env_file(path: Path) -> None:
    """Minimal .env reader (KEY=value lines, # comments). Real environment variables win."""
    if not path.is_file():
        return
    for line in path.read_text().splitlines():
        line = line.split(" #", 1)[0].strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


if os.getenv("WIP_NO_DOTENV") != "1":
    _load_env_file(ROOT.parent.parent / ".env")   # repo-root .env, shared with the keeper

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{ROOT / 'wip.db'}")
CLAUDE_MODEL = os.getenv("CLAUDE_MODEL", "claude-opus-5-5")
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "dev-admin")          # protects admin + keeper endpoints
KEEPER_TOKEN = os.getenv("KEEPER_TOKEN", "dev-keeper")
DISPUTE_WINDOW_SECS = int(os.getenv("DISPUTE_WINDOW_SECS", "600"))  # 10 min on devnet
INGEST_INTERVAL_SECS = int(os.getenv("INGEST_INTERVAL_SECS", "300"))
MAX_ARTICLES_PER_FEED = int(os.getenv("MAX_ARTICLES_PER_FEED", "15"))
STORY_WINDOW_HOURS = int(os.getenv("STORY_WINDOW_HOURS", "72"))
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")


# Free AI option: any OpenAI-compatible chat endpoint. Defaults point at Google's Gemini free tier;
# Groq, OpenRouter ":free" models or a local Ollama (http://localhost:11434/v1, no key) work the same way.
LLM_PROVIDER = os.getenv("LLM_PROVIDER", "auto").lower()      # auto (free only) | openai | claude (paid) | none
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai").rstrip("/")
LLM_API_KEY = os.getenv("LLM_API_KEY", "")
LLM_MODEL = os.getenv("LLM_MODEL", "gemini-2.5-flash")
OFFLINE = os.getenv("WIP_OFFLINE") == "1"                      # tests: no network calls from drafting/resolution


def claude_enabled() -> bool:
    """Claude is used when an API key is set or `ant auth login` created a profile."""
    if os.getenv("WIP_DISABLE_CLAUDE") == "1":
        return False
    if os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"):
        return True
    return (Path.home() / ".config" / "anthropic").exists()


def llm_provider() -> str:
    """Which model backend drafts and resolves: 'claude', 'openai' (free, OpenAI-compatible) or 'none' (rules only)."""
    if LLM_PROVIDER == "none" or OFFLINE:
        return "none"
    if LLM_PROVIDER == "claude":
        return "claude" if claude_enabled() else "none"
    openai_ready = bool(LLM_API_KEY) or "localhost" in LLM_BASE_URL or "127.0.0.1" in LLM_BASE_URL
    # "auto" never picks the paid Claude API on its own: free endpoint if configured, else rules only
    return "openai" if openai_ready else "none"

# ---- house combos (test USDC on Solana devnet) ----
SOLANA_RPC_URL = os.getenv("SOLANA_RPC_URL", "https://api.devnet.solana.com")
KEEPER_PUBKEY = os.getenv("KEEPER_PUBKEY", "FacFLvNU4JH8sQrmYffwg3gECgoas3e4igSwqeAAhmFe")
USDC_MINT = os.getenv("USDC_MINT", "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ")
USDC_DECIMALS = 6
COMBO_EDGE = float(os.getenv("COMBO_EDGE", "0.05"))           # house margin on combined odds
COMBO_MAX_PAYOUT = float(os.getenv("COMBO_MAX_PAYOUT", "250"))
COMBO_MAX_ODDS = float(os.getenv("COMBO_MAX_ODDS", "100"))
COMBO_HOUSE_LIMIT = float(os.getenv("COMBO_HOUSE_LIMIT", "2000"))  # total payout the house will owe at once
COMBO_QUOTE_SECS = int(os.getenv("COMBO_QUOTE_SECS", "120"))

# ---- Telegram channel bot (free: make a bot with @BotFather, add it to a channel as admin) ----
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "")
TELEGRAM_CHAT_ID = os.getenv("TELEGRAM_CHAT_ID", "")      # e.g. @wipmarket or -100123...
WEB_URL = os.getenv("WEB_URL", "https://mestarkris.github.io/wip-market").rstrip("/")
