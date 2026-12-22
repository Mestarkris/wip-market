"""Save a copy of the news to stories.json on the repo's `snapshot` branch, for when the engine cannot be reached.

The branch always holds a single commit without history (it is replaced each time), so the repo does not grow.
Usage: python3 scripts/publish_snapshot.py <engine url> <owner/repo>
"""
import json
import subprocess
import sys
import urllib.request
from datetime import datetime, timezone

engine, repo = sys.argv[1:3]


def gh(method: str, path: str, body: dict, check: bool = True):
    r = subprocess.run(["gh", "api", "-X", method, f"repos/{repo}/git/{path}", "--input", "-"],
                       input=json.dumps(body), capture_output=True, text=True, timeout=60)
    if r.returncode:
        if not check:
            return None
        sys.exit(f"{method} {path}: {r.stderr.strip()[:300]}")
    return json.loads(r.stdout)


with urllib.request.urlopen(f"{engine}/stories?limit=150", timeout=60) as r:
    stories = json.load(r)
if not stories:
    sys.exit("no stories to save")

content = json.dumps({"saved_at": datetime.now(timezone.utc).isoformat(), "stories": stories},
                     ensure_ascii=False, separators=(",", ":"))
tree = gh("POST", "trees", {"tree": [{"path": "stories.json", "mode": "100644", "type": "blob", "content": content}]})
commit = gh("POST", "commits", {"message": "Saved copy of the news", "tree": tree["sha"], "parents": []})
if not gh("PATCH", "refs/heads/snapshot", {"sha": commit["sha"], "force": True}, check=False):
    gh("POST", "refs", {"ref": "refs/heads/snapshot", "sha": commit["sha"]})
print(f"saved {len(stories)} stories ({len(content) // 1024} KB)")
