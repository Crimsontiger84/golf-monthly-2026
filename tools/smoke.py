#!/usr/bin/env python3
"""페어웨이 2026 배포 전 로컬 Playwright 스모크 테스트 (375px 라이트·다크).

점검 대상:
  - 홈(#/), 공개 월호 각 1화면(#/YYYY-MM), 아카이브(#/archive), TGL(#/tgl)
  - 기사 상세 2개(월호 1 + TGL 1), 정적 기사 페이지 2개(a/<id>.html 월호 1 + TGL 1)
점검 항목:
  - 가로 스크롤 0px, 콘솔/페이지 에러 0건, 로컬 깨진 이미지 0건
"""
from __future__ import annotations

import http.server
import json
import sys
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server():
    handler = lambda *a, **kw: QuietHandler(*a, directory=str(ROOT), **kw)
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def build_targets() -> list[tuple[str, str, str]]:
    idx = json.loads((DATA_DIR / "index.json").read_text(encoding="utf-8"))
    year = int(idx.get("year") or 2026)
    pub_months = sorted([int(m["month"]) for m in idx.get("months", []) if m.get("status") == "published"])

    targets: list[tuple[str, str, str]] = [
        ("home", "/index.html#/", "#app-root section"),
        ("magazine", "/index.html#/magazine", "#app-root section"),
    ]
    for m in pub_months:
        mm = f"{m:02d}"
        targets.append((f"month-{mm}", f"/index.html#/{year}-{mm}", "#app-root section"))

    targets.append(("archive", "/index.html#/archive", "#app-root section"))
    targets.append(("tgl", "/index.html#/tgl", "#app-root section"))

    # Latest lead article
    lead_idx_path = DATA_DIR / "lead" / "index.json"
    if lead_idx_path.exists():
        lead_idx = json.loads(lead_idx_path.read_text(encoding="utf-8"))
        latest_lead = (lead_idx.get("latest") or "").strip()
        if latest_lead:
            targets.append(("lead-latest", f"/index.html#/lead/{latest_lead}", "#app-root section"))

    # Monthly article detail + static page
    latest_mm = f"{pub_months[-1]:02d}" if pub_months else "11"
    m_arts = json.loads((DATA_DIR / str(year) / f"{latest_mm}.articles.json").read_text(encoding="utf-8")).get("articles", [])
    if m_arts:
        maid = m_arts[0]["id"]
        targets.append(("article-monthly", f"/index.html#/{year}-{latest_mm}/article/{maid}", "#app-root article"))
        targets.append(("static-monthly", f"/a/{maid}.html", "article.card h1"))

    # TGL article detail + static page
    tgl_aid = ""
    for tf in sorted((DATA_DIR / "tgl" / "archive").glob("*.json"), reverse=True):
        items = json.loads(tf.read_text(encoding="utf-8")).get("items", [])
        for it in reversed(items):
            if it.get("type") == "article" and it.get("id"):
                tgl_aid = it["id"]
                break
        if tgl_aid:
            break
    if tgl_aid:
        targets.append(("article-tgl", f"/index.html#/tgl/article/{tgl_aid}", "#app-root article"))
        targets.append(("static-tgl", f"/a/{tgl_aid}.html", "article.card h1"))

    return targets


def main() -> int:
    t0 = time.perf_counter()
    targets = build_targets()
    httpd, port = start_server()
    base = f"http://127.0.0.1:{port}"
    failures: list[str] = []
    checked = 0

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="msedge", headless=True)
            for theme in ("light", "dark"):
                ctx = browser.new_context(
                    viewport={"width": 375, "height": 812},
                    color_scheme=theme,
                    service_workers="block",
                )
                page = ctx.new_page()
                page.add_init_script(f"localStorage.setItem('fairway2026_theme', {theme!r});")

                for name, path, wait_sel in targets:
                    errs: list[str] = []
                    on_console = lambda m, _e=errs: _e.append(f"console.{m.type}: {m.text}") if m.type == "error" else None
                    on_pageerr = lambda e, _e=errs: _e.append(f"pageerror: {e}")
                    page.on("console", on_console)
                    page.on("pageerror", on_pageerr)
                    try:
                        resp = page.goto(base + path, wait_until="domcontentloaded", timeout=20000)
                        if resp is not None and resp.status >= 400:
                            failures.append(f"[{theme}] {name}: HTTP {resp.status}")
                            continue
                        page.wait_for_selector(wait_sel, timeout=12000)
                        page.wait_for_timeout(300)
                        info = page.evaluate(
                            """(origin) => {
                                const overflow = document.documentElement.scrollWidth - window.innerWidth;
                                const broken = [];
                                for (const img of document.querySelectorAll('img')) {
                                    const s = getComputedStyle(img);
                                    if (s.display === 'none' || s.visibility === 'hidden' || img.offsetWidth === 0) continue;
                                    const src = img.currentSrc || img.src || '';
                                    if (!src.startsWith(origin)) continue;
                                    const inView = img.getBoundingClientRect().top < window.innerHeight * 1.2;
                                    if (img.complete && img.naturalWidth === 0) {
                                        broken.push(src);
                                    } else if (inView && img.loading !== 'lazy' && (!img.complete || img.naturalWidth === 0)) {
                                        broken.push(src);
                                    }
                                }
                                return { overflow, broken };
                            }""",
                            base,
                        )
                        checked += 1
                        if info["overflow"] > 0:
                            failures.append(f"[{theme}] {name}: horizontal overflow {info['overflow']}px")
                        if info["broken"]:
                            failures.append(f"[{theme}] {name}: broken local images {info['broken'][:2]}")
                        if errs:
                            failures.append(f"[{theme}] {name}: {errs[0]}")
                    except Exception as exc:
                        failures.append(f"[{theme}] {name}: {type(exc).__name__}: {exc}")
                    finally:
                        page.remove_listener("console", on_console)
                        page.remove_listener("pageerror", on_pageerr)
                ctx.close()
            browser.close()
    finally:
        httpd.shutdown()

    elapsed = time.perf_counter() - t0
    if failures:
        print(f"SMOKE FAIL (fairway): {len(failures)} issue(s) across {checked} views ({elapsed:.2f}s)")
        for f in failures[:15]:
            print(f"  - {f}")
        return 1
    print(f"SMOKE PASS (fairway): {checked} views (375px light+dark), 0 overflow, 0 errors, 0 broken images ({elapsed:.2f}s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
