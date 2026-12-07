#!/usr/bin/env python3
"""Capture official TGL/WTGL website screenshots per PRD F5."""

from __future__ import annotations

import argparse
import io
import json
import shutil
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent.parent
CONFIG_PATH = ROOT / "data" / "tgl" / "sources.json"
STATUS_PATH = ROOT / "data" / "tgl" / "status.json"
LATEST_SHOTS_PATH = ROOT / "data" / "tgl" / ".latest_screenshots.json"
SHOTS_ROOT = ROOT / "assets" / "tgl" / "screenshots"

KST = timezone(timedelta(hours=9))
MAX_BYTES = 300 * 1024
VIEWPORT = {"width": 1280, "height": 800}

COOKIE_SELECTORS = [
    "#onetrust-accept-btn-handler",
    "#onetrust-reject-all-handler",
    "button:has-text('Accept All')",
    "button:has-text('Accept Cookies')",
    "button:has-text('Accept')",
    "button:has-text('I Agree')",
    "button[aria-label='Close']",
    "button[aria-label='close']",
    "[data-testid='cookie-accept']",
    ".onetrust-close-btn-handler",
]


def check_robots_allowed(url: str, cache: dict[str, RobotFileParser]) -> bool:
    parsed = urlparse(url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    if origin not in cache:
        rp = RobotFileParser()
        rp.set_url(f"{origin}/robots.txt")
        try:
            rp.read()
        except Exception:
            # Conservative: if robots.txt fails to fetch, allow standard root read only if needed
            cache[origin] = None
            return True
        cache[origin] = rp
    rp = cache[origin]
    if rp is None:
        return True
    return rp.can_fetch("*", url)


def dismiss_popups(page) -> str | None:
    """Try closing cookie banners or modal overlays. Return a note if popup handling failed."""
    try:
        for sel in COOKIE_SELECTORS:
            loc = page.locator(sel).first
            if loc.count() > 0 and loc.is_visible(timeout=500):
                try:
                    loc.click(timeout=1500)
                    page.wait_for_timeout(400)
                except Exception:
                    pass
        # Escape key fallback for generic modals
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        return None
    except Exception as exc:
        return f"팝업 닫기 시도 중 예외 발생: {type(exc).__name__}"


def png_bytes_to_webp(png_bytes: bytes, dest: Path) -> int:
    img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    for quality in (70, 62, 54, 46, 38, 30):
        buf = io.BytesIO()
        img.save(buf, format="WEBP", quality=quality, method=6)
        data = buf.getvalue()
        if len(data) <= MAX_BYTES or quality == 30:
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            return len(data)
    return dest.stat().st_size


ROOT_DIR_LOCAL = Path(__file__).resolve().parents[2] / "raw" / "tgl" / "screenshots_archive"


def cleanup_old_screenshots(now_kst: datetime, force: bool = False) -> list[str]:
    """Delete screenshot folders older than 30 days on Mondays (or when forced) and mark archived."""
    if not force and now_kst.weekday() != 0:
        return []

    cutoff = (now_kst - timedelta(days=30)).date()
    removed_dates: list[str] = []
    # 공식 사이트 차단으로 새 캡처가 없을 때 마지막 정상 캡처는 지우지 않는다(2026-12-07)
    in_use: set[str] = set()
    try:
        for shot in json.loads(STATUS_PATH.read_text(encoding="utf-8")).get("screenshots", []):
            parts = shot.get("path", "").split("/")
            if len(parts) >= 2:
                in_use.add(parts[-2])
    except Exception:
        pass
    if SHOTS_ROOT.exists():
        for child in sorted(SHOTS_ROOT.iterdir()):
            if not child.is_dir():
                continue
            try:
                folder_date = datetime.strptime(child.name, "%Y-%m-%d").date()
            except ValueError:
                continue
            if folder_date < cutoff and child.name not in in_use:
                # 대표 지시(2026-12-07): 지우지 말고 로컬 보관 폴더로 옮김(raw/는 git 제외, 사이트엔 안 올라감)
                keep = ROOT_DIR_LOCAL / child.name
                keep.parent.mkdir(parents=True, exist_ok=True)
                if keep.exists():
                    shutil.rmtree(keep, ignore_errors=True)
                shutil.move(str(child), str(keep))
                removed_dates.append(child.name)

    if removed_dates and STATUS_PATH.exists():
        try:
            status = json.loads(STATUS_PATH.read_text(encoding="utf-8"))
            changed = False
            for shot in status.get("screenshots", []):
                path_str = shot.get("path", "")
                if any(f"/{d}/" in path_str for d in removed_dates):
                    shot["archived"] = True
                    changed = True
            if changed:
                STATUS_PATH.write_text(json.dumps(status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        except Exception:
            pass

    return removed_dates


def main() -> int:
    parser = argparse.ArgumentParser(description="Capture official TGL/WTGL screenshots")
    parser.add_argument("--date", help="Override KST date (YYYY-MM-DD)")
    parser.add_argument("--update-status", action="store_true", help="Update screenshots list inside data/status.json")
    parser.add_argument("--force-cleanup", action="store_true", help="Force 30-day retention cleanup regardless of weekday")
    args = parser.parse_args()

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("ERROR: playwright is not installed. Run: pip install playwright && python -m playwright install chromium", file=sys.stderr)
        return 1

    sources = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    now_kst = datetime.now(KST)
    date_str = args.date or now_kst.strftime("%Y-%m-%d")
    out_dir = SHOTS_ROOT / date_str
    out_dir.mkdir(parents=True, exist_ok=True)

    removed = cleanup_old_screenshots(now_kst, force=args.force_cleanup)
    if removed:
        print(f"Cleaned up expired screenshot directories (>30 days): {', '.join(removed)}")

    targets = []
    for league in ("TGL", "WTGL"):
        league_cfg = sources.get("official_sites", {}).get(league, {})
        for page_key in league_cfg.get("screenshot_pages", []):
            url = league_cfg.get("pages", {}).get(page_key)
            if url:
                targets.append((league, page_key, url))

    robots_cache: dict[str, RobotFileParser] = {}
    results = []

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
        )
        context = browser.new_context(
            viewport=VIEWPORT,
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            locale="en-US",
            timezone_id="Asia/Seoul",
        )

        for league, page_key, url in targets:
            if not check_robots_allowed(url, robots_cache):
                print(f"SKIP (robots.txt disallow): {league} {page_key} {url}")
                continue

            filename = f"{league.lower()}-{page_key}.webp"
            dest = out_dir / filename
            rel_path = f"assets/tgl/screenshots/{date_str}/{filename}"
            notes = None
            page = context.new_page()

            try:
                # Abort heavy background videos that can stall Chromium compositor
                page.route(
                    "**/*.{mp4,m3u8,webm,mov}",
                    lambda route: route.abort(),
                )
                resp = page.goto(url, wait_until="load", timeout=40000)
                if resp and resp.status >= 400:
                    print(f"SKIP (HTTP {resp.status}): {league} {page_key} {url}")
                    continue
                try:
                    page.wait_for_function("() => document.body && document.body.innerText.trim().length > 80", timeout=10000)
                except Exception:
                    pass
                page.wait_for_timeout(2500)

                popup_note = dismiss_popups(page)
                if popup_note:
                    notes = popup_note

                page.evaluate("window.scrollTo(0, 0)")
                page.wait_for_timeout(300)

                png_bytes = None
                size_bytes = 0
                for attempt in range(3):
                    try:
                        png_bytes = page.screenshot(full_page=False, type="png", timeout=25000)
                        size_bytes = png_bytes_to_webp(png_bytes, dest)
                        if size_bytes >= 5000 or attempt == 2:
                            break
                        # Likely still hydrating / splash overlay; nudge layout and wait
                        page.evaluate("window.scrollTo(0, 120); setTimeout(() => window.scrollTo(0, 0), 200);")
                        page.wait_for_timeout(3000)
                        dismiss_popups(page)
                    except Exception:
                        if attempt == 2:
                            raise
                        page.wait_for_timeout(1500)
                if size_bytes < 5000:
                    notes = (notes + "; " if notes else "") + "공식 홈페이지 히어로 로딩 지연으로 간략 화면 캡처"
                captured_at = datetime.now(KST).isoformat(timespec="seconds")

                results.append(
                    {
                        "league": league,
                        "page": page_key,
                        "path": rel_path,
                        "source_url": page.url or url,
                        "captured_at": captured_at,
                        "notes": notes,
                    }
                )
                print(f"CAPTURED {rel_path} ({size_bytes // 1024} KB)")
            except Exception as exc:
                print(f"WARN capture failed for {league} {page_key} ({url}): {exc}", file=sys.stderr)
            finally:
                page.close()

        browser.close()

    LATEST_SHOTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    LATEST_SHOTS_PATH.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    if args.update_status and STATUS_PATH.exists():
        status = json.loads(STATUS_PATH.read_text(encoding="utf-8"))
        status["screenshots"] = results
        STATUS_PATH.write_text(json.dumps(status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"Total screenshots captured: {len(results)}")
    return 0 if results else 1


if __name__ == "__main__":
    raise SystemExit(main())
