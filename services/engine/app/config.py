"""Runtime configuration, read from environment variables (see ../../.env.example)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{ROOT / 'wip.db'}")
CLAUDE_MODEL = os.getenv("CLAUDE_MODEL", "claude-opus-5-5")
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "dev-admin")          # protects admin + keeper endpoints
KEEPER_TOKEN = os.getenv("KEEPER_TOKEN", "dev-keeper")
DISPUTE_WINDOW_SECS = int(os.getenv("DISPUTE_WINDOW_SECS", "600"))  # 10 min on devnet
INGEST_INTERVAL_SECS = int(os.getenv("INGEST_INTERVAL_SECS", "300"))
MAX_ARTICLES_PER_FEED = int(os.getenv("MAX_ARTICLES_PER_FEED", "15"))
STORY_WINDOW_HOURS = int(os.getenv("STORY_WINDOW_HOURS", "72"))
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")


def claude_enabled() -> bool:
    """Claude is used when an API key is set or `ant auth login` created a profile."""
    if os.getenv("WIP_DISABLE_CLAUDE") == "1":
        return False
    if os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"):
        return True
    return (Path.home() / ".config" / "anthropic").exists()
