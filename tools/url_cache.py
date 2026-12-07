"""Shared URL check cache (7d 2xx/3xx, 24h 403/429 cooldown) and YouTube Data API v3 batch helper.

Standard-library only so all golf-monthly-2026 tools (validate.py, tgl/validate.py, check_videos.py)
can import it cleanly. API keys are passed exclusively via X-Goog-Api-Key HTTP header and scrubbed
from any diagnostic strings.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

OK_TTL_SECONDS = 7 * 24 * 3600       # 7 days for HTTP 2xx/3xx
COOLDOWN_TTL_SECONDS = 24 * 3600     # 24 hours for HTTP 403/429 bot-block cooldown
YOUTUBE_BATCH_SIZE = 50
_KEY_PARAM_RE = re.compile(r"([?&]key=)[^&\s'\"#]+", re.IGNORECASE)


def scrub_secrets(text: str, secret: str = "") -> str:
    """Remove any API key value or key= query parameter from log/error strings."""
    cleaned = _KEY_PARAM_RE.sub(r"\1***", str(text))
    if secret:
        cleaned = cleaned.replace(secret, "***")
    return cleaned


def load_youtube_api_key(company_root: Path) -> str:
    """Load YOUTUBE_API_KEY from environment or read-only from D:\\AI_Company\\.env.

    If YOUTUBE_API_KEY is explicitly present in os.environ (even as an empty string),
    return that value directly so callers/tests can disable API mode via YOUTUBE_API_KEY="".
    """
    if "YOUTUBE_API_KEY" in os.environ:
        return os.environ["YOUTUBE_API_KEY"].strip()

    env_path = company_root / ".env"
    if not env_path.is_file():
        return ""
    try:
        for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() == "YOUTUBE_API_KEY":
                return v.strip().strip('"').strip("'")
    except OSError:
        return ""
    return ""


class UrlCache:
    """Thread-safe local JSON cache for HTTP reachability checks.

    - 2xx/3xx: cached for 7 days (unless caller requests allow_ok=False).
    - 403/429: 24-hour cooldown (unless caller requests allow_cooldown=False).
    - Failures (404/410/5xx/network errors): NEVER cached; removes any stale entry.
    """

    def __init__(self, path: Path, enabled: bool = True):
        self.path = Path(path)
        self.enabled = enabled
        self._lock = threading.Lock()
        self._entries: dict[str, dict] = {}
        self._dirty = False
        self._load()

    def _load(self) -> None:
        if not self.path.is_file():
            return
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            entries = data.get("entries", {}) if isinstance(data, dict) else {}
            if isinstance(entries, dict):
                self._entries = entries
        except Exception:
            self._entries = {}

    def get(
        self,
        url: str,
        *,
        allow_ok: bool = True,
        allow_cooldown: bool = True,
    ) -> dict | None:
        """Return cached entry dict {status, final_url, checked_at, kind} or None."""
        if not self.enabled or not url:
            return None
        now = time.time()
        with self._lock:
            entry = self._entries.get(url)
            if not isinstance(entry, dict):
                return None
            status = entry.get("status")
            checked_at = entry.get("checked_at")
            if not isinstance(status, int) or not isinstance(checked_at, (int, float)):
                return None
            age = now - float(checked_at)
            if age < 0:
                return None
            if 200 <= status < 400:
                if allow_ok and age < OK_TTL_SECONDS:
                    return {**entry, "kind": "ok"}
                return None
            if status in (403, 429):
                if allow_cooldown and age < COOLDOWN_TTL_SECONDS:
                    return {**entry, "kind": "cooldown"}
                return None
            return None

    def record(self, url: str, status: int | None, final_url: str = "") -> None:
        """Store 2xx/3xx or 403/429 results; purge stale entry on any other status/error."""
        if not url:
            return
        with self._lock:
            if isinstance(status, int) and (200 <= status < 400 or status in (403, 429)):
                self._entries[url] = {
                    "status": status,
                    "final_url": final_url or url,
                    "checked_at": round(time.time(), 1),
                }
                self._dirty = True
            else:
                # Never cache 404/410/5xx/connection failures; evict any stale entry
                if url in self._entries:
                    del self._entries[url]
                    self._dirty = True

    def save(self) -> None:
        """Prune expired entries and persist cache JSON."""
        with self._lock:
            if not self._dirty and self.path.is_file():
                return
            now = time.time()
            pruned: dict[str, dict] = {}
            for u, entry in self._entries.items():
                if not isinstance(entry, dict):
                    continue
                st = entry.get("status")
                ts = entry.get("checked_at")
                if not isinstance(st, int) or not isinstance(ts, (int, float)):
                    continue
                age = now - float(ts)
                if 200 <= st < 400 and age < OK_TTL_SECONDS:
                    pruned[u] = entry
                elif st in (403, 429) and age < COOLDOWN_TTL_SECONDS:
                    pruned[u] = entry
            self._entries = pruned
            self.path.parent.mkdir(parents=True, exist_ok=True)
            payload = {"version": 1, "entries": pruned}
            self.path.write_text(
                json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            self._dirty = False


def fetch_youtube_videos_batch(
    video_ids: list[str],
    api_key: str,
    timeout: int = 15,
) -> tuple[dict[str, dict], int, bool, str | None]:
    """Check YouTube videos in batches of 50 via YouTube Data API v3 videos.list.

    Returns (videos_by_id, api_calls, ok, error_reason).
    - Passes api_key exclusively via X-Goog-Api-Key header (never in URL).
    - On missing key, quota error, HTTP error, or network error, returns ok=False
      so callers automatically fall back to oEmbed.
    """
    unique_ids = list(dict.fromkeys(v for v in video_ids if v))
    if not api_key:
        return {}, 0, False, "API key not configured"
    if not unique_ids:
        return {}, 0, True, None

    results: dict[str, dict] = {}
    api_calls = 0

    for idx in range(0, len(unique_ids), YOUTUBE_BATCH_SIZE):
        chunk = unique_ids[idx : idx + YOUTUBE_BATCH_SIZE]
        url = f"https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id={','.join(chunk)}"
        req = urllib.request.Request(
            url,
            headers={
                "X-Goog-Api-Key": api_key,
                "Accept": "application/json",
            },
            method="GET",
        )
        api_calls += 1
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            reason = f"HTTP {exc.code}"
            try:
                body = json.loads(exc.read().decode("utf-8", errors="ignore"))
                err_items = (body.get("error") or {}).get("errors") or []
                if err_items and isinstance(err_items[0], dict) and err_items[0].get("reason"):
                    reason = f"HTTP {exc.code} ({err_items[0]['reason']})"
            except Exception:
                pass
            return {}, api_calls, False, scrub_secrets(reason, api_key)
        except Exception as exc:
            return {}, api_calls, False, scrub_secrets(type(exc).__name__, api_key)

        for item in data.get("items", []):
            vid = item.get("id")
            if not vid:
                continue
            snippet = item.get("snippet") or {}
            status = item.get("status") or {}
            results[vid] = {
                "title": snippet.get("title", ""),
                "channel_id": snippet.get("channelId", ""),
                "channel_title": snippet.get("channelTitle", ""),
                "privacy_status": status.get("privacyStatus", ""),
                "embeddable": status.get("embeddable", True),
            }

    return results, api_calls, True, None
