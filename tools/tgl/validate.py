#!/usr/bin/env python3
"""Validate TGL/WTGL Hub data files per PRD §6.3."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import re
import subprocess
import sys
import threading
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import requests
from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parent.parent.parent
TOOLS_DIR = ROOT / "tools"
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))
from url_cache import UrlCache, fetch_youtube_videos_batch, load_youtube_api_key  # noqa: E402

DATA_DIR = ROOT / "data" / "tgl"
ARCHIVE_DIR = DATA_DIR / "archive"
SCHEMA_DIR = Path(__file__).resolve().parent / "schema"
CONFIG_PATH = ROOT / "data" / "tgl" / "sources.json"
CACHE_PATH = ROOT / "raw" / "url_cache.json"

MAX_SHOT_BYTES = 300 * 1024
TRACKING_PARAMS = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "fbclid",
    "gclid",
    "mc_cid",
    "mc_eid",
    "ref",
    "ref_src",
    "si",
}
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
}



NON_MEDIA = ("tglgolf.com", "wtglgolf.com", "lpga.com", "pgatour.com", "youtube.com", "youtu.be")


def is_non_media(url):
    host = urlparse(url).netloc.lower().removeprefix("www.")
    return any(host == d or host.endswith("." + d) for d in NON_MEDIA)


def normalize_url(url: str) -> str:
    p = urlparse(url.strip())
    query_pairs = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=False) if k.lower() not in TRACKING_PARAMS]
    path = p.path.rstrip("/") or "/"
    return urlunparse((p.scheme.lower(), p.netloc.lower(), path, "", urlencode(query_pairs, doseq=True), ""))


def get_domain(url: str) -> str:
    host = urlparse(url).netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    return host


_ABBREV_RE = re.compile(r"\b(No|vs|St|Mr|Mrs|Ms|Dr|Jr|Sr|Jan|Feb|Mar|Apr|Aug|Sep|Sept|Oct|Nov|Dec)\.", re.I)


def split_english_sentences(text: str) -> list[str]:
    """Split English summary text into sentences without breaking on abbreviations or decimals."""
    cleaned = text.strip()
    if not cleaned:
        return []
    # Protect common abbreviations, U.S., single-letter initials (e.g. "M. "), and decimals
    protected = _ABBREV_RE.sub(lambda m: m.group(1) + "<DOT>", cleaned)
    protected = re.sub(r"\bU\.S\.", "U<DOT>S<DOT>", protected)
    protected = re.sub(r"\b([A-Z])\.\s+", r"\1<DOT> ", protected)
    protected = re.sub(r"(\d)\.(\d)", r"\1<DOT>\2", protected)
    parts = re.split(r"(?<=[.!?])\s+", protected)
    return [p.replace("<DOT>", ".").strip() for p in parts if p.strip()]


def count_english_words(sentence: str) -> int:
    return len(re.findall(r"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*", sentence))


def load_previous_commit_snapshot() -> tuple[dict[str, set[str]], int, set[str]]:
    """Return ({month: set(ids)}, total_count, normalized_urls) from HEAD commit if git history exists."""
    try:
        res = subprocess.run(
            ["git", "ls-tree", "-r", "--name-only", "HEAD", "data/tgl/archive"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode != 0:
            return {}, 0, set()
        prev_by_month: dict[str, set[str]] = {}
        prev_urls: set[str] = set()
        total = 0
        for rel in [line.strip() for line in res.stdout.splitlines() if line.strip().endswith(".json")]:
            show = subprocess.run(
                ["git", "show", f"HEAD:{rel}"],
                cwd=ROOT,
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=False,
            )
            if show.returncode != 0:
                continue
            doc = json.loads(show.stdout)
            month = doc.get("month", Path(rel).stem)
            items = doc.get("items", [])
            ids = {item["id"] for item in items if "id" in item}
            prev_by_month[month] = ids
            total += len(ids)
            for item in items:
                for key in ("source_url", "read_url"):
                    u = item.get(key)
                    if isinstance(u, str) and u.strip():
                        prev_urls.add(normalize_url(u))
                for srcd in item.get("sources") or []:
                    su = srcd.get("url") if isinstance(srcd, dict) else None
                    if isinstance(su, str) and su.strip():
                        prev_urls.add(normalize_url(su))
        return prev_by_month, total, prev_urls
    except Exception:
        return {}, 0, set()


def load_previous_commit_archive_ids() -> tuple[dict[str, set[str]], int]:
    """Return ({month: set(ids)}, total_count) from HEAD commit if git history exists."""
    prev_by_month, total, _ = load_previous_commit_snapshot()
    return prev_by_month, total


def check_youtube_oembed(
    video_id: str,
    allowed_handles: set[str],
    allowed_names: set[str],
    session: requests.Session,
) -> tuple[bool, str | None, bool]:
    """Return (ok, message, is_warning_only)."""
    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    oembed_url = f"https://www.youtube.com/oembed?url={watch_url}&format=json"
    try:
        r = session.get(oembed_url, timeout=12)
        if r.status_code in (404, 400, 401):
            return False, f"YouTube oEmbed failed ({r.status_code}) for {video_id}", False
        if r.status_code in (403, 429):
            return True, f"YouTube oEmbed rate-limited ({r.status_code}) for {video_id}", True
        if r.status_code >= 400:
            return False, f"YouTube oEmbed HTTP {r.status_code} for {video_id}", False
        info = r.json()
        author_url = (info.get("author_url") or "").lower().rstrip("/")
        author_name = (info.get("author_name") or "").lower().strip()
        handle_match = any(h in author_url for h in allowed_handles if h)
        name_match = author_name in allowed_names
        if not (handle_match or name_match):
            return False, f"YouTube channel not in allowlist: {info.get('author_name')} ({info.get('author_url')}) for {video_id}", False
        return True, None, False
    except Exception as exc:
        return True, f"YouTube oEmbed network error for {video_id}: {type(exc).__name__}", True


def check_http_url(url: str, session: requests.Session) -> tuple[int | None, str, str | None]:
    """Check URL status and resolve redirects. Returns (status_code, final_url, error_str)."""
    try:
        r = session.head(url, allow_redirects=True, timeout=12)
        if r.status_code >= 400:
            r = session.get(url, allow_redirects=True, timeout=15, stream=True)
            r.close()
        return r.status_code, r.url, None
    except requests.RequestException as exc:
        return None, url, f"{type(exc).__name__}"


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate TGL/WTGL Highlights Hub data")
    parser.add_argument("--check", action="store_true", help="Output compact <=20 line summary for Claude")
    parser.add_argument("--no-network", action="store_true", help="Skip live HTTP/YouTube checks")
    parser.add_argument("--no-rewrite", action="store_true", help="Do not rewrite redirected URLs in place")
    parser.add_argument("--no-cache", action="store_true", help="Bypass local URL cache and 24h 403/429 cooldown")
    parser.add_argument("--no-yt-api", action="store_true", help="Force YouTube oEmbed fallback instead of Data API v3")
    args = parser.parse_args()

    errors: list[str] = []
    warnings: list[str] = []

    if not CONFIG_PATH.exists():
        errors.append("Missing config/sources.json")
        sources = {}
    else:
        sources = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))

    allowed_domains = {d.lower().removeprefix("www.") for d in sources.get("allowed_article_domains", [])}
    official_domains = {
        get_domain(cfg.get("base_url", ""))
        for cfg in sources.get("official_sites", {}).values()
        if cfg.get("base_url")
    }
    allowed_yt_handles = set()
    allowed_yt_channel_ids = set()
    allowed_yt_names = set()
    for ch in sources.get("youtube_channels", []):
        if ch.get("handle"):
            allowed_yt_handles.add(ch["handle"].lower())
        if ch.get("channel_id"):
            cid_low = ch["channel_id"].lower()
            allowed_yt_handles.add(cid_low)
            allowed_yt_channel_ids.add(cid_low)
        if ch.get("name"):
            allowed_yt_names.add(ch["name"].lower())

    # 1. Load schemas
    status_schema = json.loads((SCHEMA_DIR / "status.schema.json").read_text(encoding="utf-8"))
    archive_schema = json.loads((SCHEMA_DIR / "archive.schema.json").read_text(encoding="utf-8"))
    status_validator = Draft202012Validator(status_schema, format_checker=FormatChecker())
    archive_validator = Draft202012Validator(archive_schema, format_checker=FormatChecker())

    # 2. Validate status.json
    status_path = DATA_DIR / "status.json"
    status_data = {}
    if not status_path.exists():
        errors.append("Missing data/status.json")
    else:
        try:
            status_data = json.loads(status_path.read_text(encoding="utf-8"))
            for err in status_validator.iter_errors(status_data):
                loc = ".".join(str(p) for p in err.path) or "(root)"
                errors.append(f"status.json [{loc}]: {err.message}")
        except Exception as exc:
            errors.append(f"status.json parse error: {exc}")

    # 3. Validate screenshots in status.json
    for shot in status_data.get("screenshots", []):
        if shot.get("archived"):
            continue
        shot_file = ROOT / shot.get("path", "")
        if not shot_file.exists():
            errors.append(f"Missing screenshot file: {shot.get('path')}")
        else:
            sz = shot_file.stat().st_size
            if sz > MAX_SHOT_BYTES:
                errors.append(f"Screenshot exceeds 300KB ({sz // 1024}KB): {shot.get('path')}")
            elif sz == 0:
                errors.append(f"Screenshot is empty: {shot.get('path')}")

    # 4. Validate archive/*.json
    archive_files = sorted(ARCHIVE_DIR.glob("*.json")) if ARCHIVE_DIR.exists() else []
    if not archive_files:
        errors.append("No monthly archive files found in data/archive/")

    seen_ids: set[str] = set()
    seen_urls: set[str] = set()
    seen_video_ids: set[str] = set()
    current_by_month: dict[str, set[str]] = {}
    all_items: list[dict] = []
    index_counts_expected: dict[str, int] = {}

    session = requests.Session()
    session.headers.update(HEADERS)

    network_tasks: list[tuple[Path, dict, dict]] = []
    docs_by_path: dict[Path, dict] = {}
    modified_paths: set[Path] = set()

    for af in archive_files:
        try:
            doc = json.loads(af.read_text(encoding="utf-8"))
        except Exception as exc:
            errors.append(f"{af.name} parse error: {exc}")
            continue
        docs_by_path[af] = doc

        for err in archive_validator.iter_errors(doc):
            loc = ".".join(str(p) for p in err.path) or "(root)"
            errors.append(f"{af.name} [{loc}]: {err.message}")

        month = doc.get("month", af.stem)
        if month != af.stem:
            errors.append(f"{af.name}: month field '{month}' does not match filename '{af.stem}'")

        items = doc.get("items", [])
        index_counts_expected[month] = len(items)
        current_by_month[month] = set()

        for item in items:
            item_id = item.get("id", "")
            item_type = item.get("type", "")
            src_url = item.get("source_url", "")
            norm = normalize_url(src_url) if src_url else ""

            if item_id in seen_ids:
                errors.append(f"Duplicate id: {item_id}")
            seen_ids.add(item_id)
            current_by_month[month].add(item_id)

            if item_type in ("article", "video"):
                if norm in seen_urls:
                    errors.append(f"Duplicate source_url: {src_url} ({item_id})")
                seen_urls.add(norm)

            if item_type == "video":
                vid = item.get("video_id", "")
                if vid in seen_video_ids:
                    errors.append(f"Duplicate video_id: {vid}")
                seen_video_ids.add(vid)

            if item_type == "article" and src_url:
                dom = get_domain(src_url)
                if allowed_domains and not any(dom == d or dom.endswith("." + d) for d in allowed_domains):
                    warnings.append(f"Article domain not in allowlist: {dom} ({item_id})")

            # F9 i18n checks: summary_en required when summary_ko is present, <=20 words/sentence
            summary_ko = item.get("summary_ko")
            summary_en = item.get("summary_en")
            has_ko = isinstance(summary_ko, str) and bool(summary_ko.strip())
            has_en = isinstance(summary_en, str) and bool(summary_en.strip())
            if has_ko and not has_en:
                errors.append(f"Missing summary_en while summary_ko is present ({item_id})")
            elif not has_ko and has_en:
                errors.append(f"summary_en must be null when summary_ko is null ({item_id})")

            if has_en:
                for sent in split_english_sentences(summary_en):
                    wc = count_english_words(sent)
                    if wc > 20:
                        warnings.append(f"summary_en sentence exceeds 20 words ({wc} words) ({item_id})")

            if item_type == "article":
                # 검수 강화(2026-12-03): 기사는 매거진 전문 + 독자가 열 수 있는 원문 링크
                body_ko = item.get("body_ko") or ""
                if not body_ko:
                    errors.append(f"article missing body_ko (magazine full text) ({item_id})")
                else:
                    if body_ko.count("## ") < 2:
                        errors.append(f"body_ko needs >=2 '## ' subheadings ({item_id})")
                    if not item.get("body_en"):
                        errors.append(f"article missing body_en ({item_id})")
                    for k in ("dek_ko", "dek_en", "read_min"):
                        if not item.get(k):
                            errors.append(f"article missing {k} ({item_id})")
                    if not item.get("sources"):
                        errors.append(f"article missing sources[] ({item_id})")
                if body_ko and not item.get("headline_ko"):
                    errors.append(f"article missing headline_ko (Korean magazine headline) ({item_id})")
                # 대표 지시(2026-12-07): 글은 타 언론 기사 종합, 원문 보기는 반드시 공식 사이트가 아닌 언론 기사
                ru = item.get("read_url")
                if not ru:
                    errors.append(f"article read_url 필수(공식 사이트가 아닌 언론 기사 URL) ({item_id})")
                elif is_non_media(ru):
                    errors.append(f"read_url이 공식·투어·영상 사이트임 — 언론 기사로 교체: {ru} ({item_id})")
                mi = item.get("media_image")
                if mi and ("github.io" in mi.get("url", "") or not mi.get("url", "").startswith("https://")):
                    errors.append(f"media_image는 언론사 서버 주소만(우리 사이트 저장 금지) ({item_id})")
                media = [s for s in (item.get("sources") or []) if s.get("url") and not is_non_media(s["url"])]
                if len({urlparse(s["url"]).netloc.lower().removeprefix("www.") for s in media}) < 2:
                    errors.append(f"sources에 서로 다른 언론 매체 기사 2곳 이상 필요(공식·투어·유튜브 제외) ({item_id})")
                vocab = item.get("vocab")
                if isinstance(vocab, list) and has_en:
                    for entry in vocab:
                        word = (entry.get("word") or "").strip()
                        if word and not re.search(rf"(?<!\w){re.escape(word)}(?!\w)", summary_en, re.I):
                            warnings.append(f"vocab word '{word}' not found in summary_en ({item_id})")

            if not args.no_network:
                network_tasks.append((af, doc, item))

            all_items.append(item)

    prev_by_month, prev_total, prev_urls = load_previous_commit_snapshot()

    net_stats = {
        "http_live": 0,
        "cached_2xx": 0,
        "cooldown_403": 0,
        "dedup_live": 0,
        "read_url_live": 0,
        "read_url_total": 0,
        "yt_mode": "skip",
        "yt_calls": 0,
        "yt_videos": 0,
    }

    if network_tasks:
        url_cache = UrlCache(CACHE_PATH, enabled=not args.no_cache)
        stats_lock = threading.Lock()
        url_locks_guard = threading.Lock()
        url_locks: dict[str, threading.Lock] = {}
        live_memo: dict[str, tuple[int | None, str, str | None]] = {}
        tls = threading.local()

        def get_session() -> requests.Session:
            sess = getattr(tls, "session", None)
            if sess is None:
                sess = requests.Session()
                sess.headers.update(HEADERS)
                tls.session = sess
            return sess

        def get_url_lock(u: str) -> threading.Lock:
            with url_locks_guard:
                lk = url_locks.get(u)
                if lk is None:
                    lk = threading.Lock()
                    url_locks[u] = lk
                return lk

        def resolve_http_url(url: str, *, force_live: bool = False) -> tuple[int | None, str, str | None]:
            if not url:
                return None, "", "EmptyURL"
            is_new_or_changed = bool(prev_urls) and (normalize_url(url) not in prev_urls)
            must_live = force_live or args.no_cache or is_new_or_changed

            with get_url_lock(url):
                if url in live_memo:
                    with stats_lock:
                        net_stats["dedup_live"] += 1
                    return live_memo[url]

                if not must_live:
                    cached = url_cache.get(url, allow_ok=True, allow_cooldown=True)
                    if cached is not None:
                        with stats_lock:
                            if cached["kind"] == "ok":
                                net_stats["cached_2xx"] += 1
                            else:
                                net_stats["cooldown_403"] += 1
                        return cached["status"], cached.get("final_url") or url, None

                res = check_http_url(url, get_session())
                live_memo[url] = res
                with stats_lock:
                    net_stats["http_live"] += 1
                code, final_url, net_err = res
                if net_err is None:
                    url_cache.record(url, code, final_url)
                else:
                    url_cache.record(url, None)
                return res

        # Batch-verify YouTube videos via YouTube Data API v3 (50 IDs/call), auto-fallback to oEmbed
        yt_video_ids = [
            it["video_id"]
            for _, _, it in network_tasks
            if it.get("type") == "video" and it.get("video_id")
        ]
        net_stats["yt_videos"] = len(dict.fromkeys(yt_video_ids))
        yt_batch_data: dict[str, dict] = {}
        yt_use_api = False
        if yt_video_ids:
            api_key = "" if args.no_yt_api else load_youtube_api_key(ROOT.parents[1])
            if api_key:
                yt_batch_data, yt_api_calls, yt_api_ok, yt_err_reason = fetch_youtube_videos_batch(
                    yt_video_ids, api_key
                )
                if yt_api_ok:
                    yt_use_api = True
                    net_stats["yt_mode"] = "api"
                    net_stats["yt_calls"] = yt_api_calls
                else:
                    warnings.append(f"YouTube Data API v3 unavailable ({yt_err_reason}); fell back to oEmbed")
                    net_stats["yt_mode"] = "oembed(fallback)"
            else:
                net_stats["yt_mode"] = "oembed"

        def run_net_check(task: tuple[Path, dict, dict]):
            af, _doc, item = task
            item_id = item.get("id", "")
            item_type = item.get("type", "")
            src_url = item.get("source_url", "")
            local_errs: list[str] = []
            local_warns: list[str] = []
            rewritten = False

            if item_type == "video" and item.get("video_id"):
                vid = item["video_id"]
                # 이미 게시(HEAD 커밋)된 영상이 나중에 삭제·비공개되면 경고만, 신규 영상은 오류(대표 승인 2026-12-22)
                already_published = any(item_id in ids for ids in prev_by_month.values())
                if yt_use_api:
                    meta = yt_batch_data.get(vid)
                    if meta is None:
                        (local_warns if already_published else local_errs).append(
                            f"YouTube video not found or private ({vid})")
                    elif meta.get("privacy_status") != "public":
                        (local_warns if already_published else local_errs).append(
                            f"YouTube video not public ({meta.get('privacy_status')}) for {vid}")
                    elif meta.get("embeddable") is False:
                        local_errs.append(f"YouTube video not embeddable for {vid}")
                    else:
                        ch_id = (meta.get("channel_id") or "").lower()
                        ch_title = (meta.get("channel_title") or "").lower().strip()
                        if not (ch_id in allowed_yt_channel_ids or ch_title in allowed_yt_names):
                            local_errs.append(
                                f"YouTube channel not in allowlist: {meta.get('channel_title')} ({meta.get('channel_id')}) for {vid}"
                            )
                        elif not (meta.get("title") or "").strip():
                            local_warns.append(f"YouTube video missing title for {vid}")
                else:
                    with stats_lock:
                        net_stats["yt_calls"] += 1
                    _ok, msg, is_warn = check_youtube_oembed(
                        vid, allowed_yt_handles, allowed_yt_names, get_session()
                    )
                    if msg:
                        gone = already_published and msg.startswith("YouTube oEmbed failed (")
                        (local_warns if is_warn or gone else local_errs).append(msg)

            if item_type == "article" and item.get("read_url"):
                with stats_lock:
                    net_stats["read_url_total"] += 1
                # Always live-check read_url every run (never skip via 7d 2xx cache)
                rcode, _rf, rerr = resolve_http_url(item["read_url"], force_live=True)
                with stats_lock:
                    net_stats["read_url_live"] += 1
                if rerr or not rcode or rcode >= 400:
                    local_errs.append(
                        f"원문보기 링크가 열리지 않음 HTTP {rcode or rerr}: {item['read_url']} ({item_id}) — 접속되는 링크로 바꾸거나 null"
                    )

            for srcd in (item.get("sources") or []) if item_type == "article" else []:
                scode, _sf, serr = resolve_http_url(srcd.get("url", ""), force_live=False)
                if serr or not scode or scode >= 400:
                    local_warns.append(f"sources link not reachable HTTP {scode or serr}: {srcd.get('url')} ({item_id})")

            if item_type == "video" and item.get("video_id"):
                pass
            elif src_url:
                code, final_url, net_err = resolve_http_url(src_url, force_live=False)
                if net_err:
                    local_warns.append(f"HTTP check error ({net_err}): {src_url}")
                elif code in (404, 410):
                    local_errs.append(f"Broken link HTTP {code}: {src_url} ({item_id})")
                elif code in (403, 429):
                    local_warns.append(f"Bot-blocked HTTP {code}: {src_url} ({item_id})")
                elif code and code >= 500:
                    local_warns.append(f"Server error HTTP {code}: {src_url} ({item_id})")
                elif code and 200 <= code < 400 and final_url:
                    final_norm = normalize_url(final_url)
                    if not args.no_rewrite and final_norm != normalize_url(src_url) and urlparse(final_url).netloc:
                        if not re.search(r"/(404|error|not-found)/?$", urlparse(final_url).path, re.I):
                            item["source_url"] = final_norm
                            rewritten = True
            return af, local_errs, local_warns, rewritten

        with ThreadPoolExecutor(max_workers=8) as ex:
            for af, le, lw, rw in ex.map(run_net_check, network_tasks):
                errors.extend(le)
                warnings.extend(lw)
                if rw:
                    modified_paths.add(af)

        url_cache.save()

        if not args.no_rewrite:
            for af in modified_paths:
                af.write_text(json.dumps(docs_by_path[af], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 4b. 기사 시점 검사(2026-12-03 검수 강화): 게시일 이후 경기 결과는 본문 끝 "## 그 후"/"## Afterward" 절에서만 언급
    later_matches = [m for m in all_items if m.get("type") == "match"]
    for it in all_items:
        if it.get("type") != "article":
            continue
        for fld, mark in (("body_ko", "## 그 후"), ("body_en", "## Afterward")):
            body = it.get(fld) or ""
            main_part = body.split(mark)[0]
            for m in later_matches:
                if m.get("league") != it.get("league") or m.get("published_at", "") <= it.get("published_at", ""):
                    continue
                if it.get("collected_at") and it["collected_at"] < m.get("published_at", ""):
                    continue  # 경기 종료 전에 수집된 기사는 그 결과를 담을 수 없음(경기 중 스코어 오탐 방지, 2026-12-17)
                sc = re.search(r"(\d+)\s*-\s*(\d+)", m.get("title", ""))
                if not sc:
                    continue
                teams = [t.strip() for t in re.split(r"\d+\s*-\s*\d+", m["title"].split("(")[0]) if t.strip()]
                earlier = {tuple(sorted(re.search(r"(\d+)\s*-\s*(\d+)", e["title"]).groups()))
                           for e in later_matches if e.get("league") == it.get("league")
                           and e.get("published_at", "") <= it.get("published_at", "")
                           and re.search(r"(\d+)\s*-\s*(\d+)", e.get("title", ""))}
                if tuple(sorted((sc[1], sc[2]))) in earlier:
                    continue  # 같은 점수의 이전 경기가 있으면 모호 → 통과
                for a, b in ((sc[1], sc[2]), (sc[2], sc[1])):
                    for hit in re.finditer(rf"(?<![\d-]){a}-{b}(?![\d-])", main_part):
                        ctx = main_part[max(0, hit.start() - 160): hit.end() + 60]
                        names = [w for t in teams for w in t.split()[:1]]
                        if any(n in ctx for n in names) or fld == "body_ko":
                            errors.append(f"{fld} 시점 오류: 게시일({it['published_at'][:10]}) 이후 경기 결과 {a}-{b} 언급 — '{mark}' 절로 옮기거나 삭제 ({it.get('id')})")
                            break

    # 5. Cumulative append-only rule vs previous git commit (HEAD)
    prev_all_ids = set().union(*prev_by_month.values()) if prev_by_month else set()
    if prev_all_ids:
        missing_ids = sorted(prev_all_ids - seen_ids)
        if missing_ids:
            errors.append(f"Append-only violation: {len(missing_ids)} existing id(s) removed (e.g. {', '.join(missing_ids[:3])})")
        if len(seen_ids) < prev_total:
            errors.append(f"Append-only violation: total archive items decreased ({prev_total} -> {len(seen_ids)})")

    # 6. Check index.json consistency
    index_path = DATA_DIR / "index.json"
    if not index_path.exists():
        errors.append("Missing data/index.json")
    else:
        try:
            idx = json.loads(index_path.read_text(encoding="utf-8"))
            idx_map = {m["month"]: m["count"] for m in idx.get("months", [])}
            if idx_map != index_counts_expected:
                errors.append(f"data/index.json mismatch: expected {index_counts_expected}, got {idx_map}")
        except Exception as exc:
            errors.append(f"data/index.json parse error: {exc}")

    # Calculate new items compared to HEAD & external media ratio for new articles
    new_counts = {"video": 0, "article": 0, "match": 0}
    new_article_total = 0
    new_article_external = 0
    for item in all_items:
        if item["id"] not in prev_all_ids:
            t = item.get("type")
            if t in new_counts:
                new_counts[t] += 1
            if t == "article":
                new_article_total += 1
                dom = get_domain(item.get("source_url", ""))
                is_official = any(dom == od or dom.endswith("." + od) for od in official_domains if od)
                if not is_official:
                    new_article_external += 1

    if new_article_total > 0 and (new_article_external * 2 < new_article_total):
        warnings.append(
            f"External media ratio below 50% for new articles: {new_article_external}/{new_article_total}"
        )

    # Daily synthesized article per in-season league (대표 지시 2026-12-10). Warning only: a missing
    # daily piece must not block the video/score update; the 08:30 Claude check follows up.
    from datetime import datetime, timedelta, timezone
    today_kst = datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%d")
    for lg, lst in (status_data.get("leagues") or {}).items():
        if lst.get("state") == "off_season":
            continue
        if not any(i.get("type") == "article" and i.get("kind") == "daily" and i.get("league") == lg
                   and str(i.get("published_at", ""))[:10] == today_kst for i in all_items):
            warnings.append(f"No {lg} daily article for {today_kst} (kind=daily)")

    result = "PASS" if not errors else "FAIL"
    updated_at = status_data.get("updated_at", "unknown")
    tgl_state = status_data.get("leagues", {}).get("TGL", {}).get("state", "unknown")
    wtgl_state = status_data.get("leagues", {}).get("WTGL", {}).get("state", "unknown")

    net_summary = (
        f"net_stats: http_live={net_stats['http_live']} cached_2xx={net_stats['cached_2xx']} "
        f"cooldown_403={net_stats['cooldown_403']} dedup_live={net_stats['dedup_live']} "
        f"read_url_live={net_stats['read_url_live']}/{net_stats['read_url_total']} | "
        f"yt={net_stats['yt_mode']} calls={net_stats['yt_calls']} videos={net_stats['yt_videos']}"
    )

    if args.check:
        print(f"RESULT: {result}")
        print(f"updated_at: {updated_at}")
        print(f"TGL: {tgl_state} | WTGL: {wtgl_state}")
        print(
            f"new_items: video {new_counts['video']}, article {new_counts['article']}, match {new_counts['match']} | total: {len(all_items)}"
        )
        print(f"external_ratio: {new_article_external}/{new_article_total}")
        print(net_summary)
        if errors:
            print("errors:")
            for e in errors[:10]:
                print(f"  - {e}")
        else:
            print("errors: none")
        print(f"warnings: {len(warnings)}")
    else:
        print(f"RESULT: {result}")
        print(f"updated_at: {updated_at}")
        print(f"TGL: {tgl_state} | WTGL: {wtgl_state}")
        print(
            f"new_items: video {new_counts['video']}, article {new_counts['article']}, match {new_counts['match']} | total: {len(all_items)}"
        )
        print(f"external_ratio: {new_article_external}/{new_article_total}")
        print(net_summary)
        if errors:
            print("ERRORS:")
            for e in errors:
                print(f"  - {e}")
        if warnings:
            print(f"WARNINGS ({len(warnings)}):")
            for w in warnings:
                print(f"  - {w}")

    return 0 if result == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
