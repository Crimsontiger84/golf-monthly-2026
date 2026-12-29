#!/usr/bin/env python3
"""페어웨이 2026 기사별 정적 HTML 페이지 생성기 (a/<article-id>.html).

대상:
  1) data/index.json 에서 status == 'published' 인 공개 월호 기사 (data/2026/MM.articles.json)
  2) data/tgl/archive/*.json 의 type == 'article' 기사

규칙:
  - 우리 기사 데이터(title, dek, body_ko 앞부분)만 사용(외부 원문 문장 복사 금지).
  - 월호 기사는 기존 일러스트 WebP → 공유용 JPG(assets/img/og/<id>.jpg, 1200x630) 생성.
  - TGL 기사는 media_image.url(외부 주소만, 로컬 저장 금지) → 관련 공식 유튜브 썸네일 → 기본 og-card.jpg 순.
  - 사람이 열면 웹진 해당 화면(#/...)으로 자연스럽게 이어지며, 검색엔진은 본문 요약·앞부분을 그대로 색인 가능.
"""
from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
TGL_DIR = DATA_DIR / "tgl"
OUT_DIR = ROOT / "a"
OG_DIR = ROOT / "assets" / "img" / "og"

SITE_URL = "https://crimsontiger84.github.io/golf-monthly-2026/"
DEFAULT_OG_IMAGE = f"{SITE_URL}assets/img/og-card.jpg"

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass


def md_to_excerpt_paragraphs(md: str, max_paras: int = 3, max_chars: int = 560) -> list[str]:
    """마크다운 본문에서 소제목/장식을 정리한 앞부분 문단 2~3개를 추출한다."""
    if not md:
        return []
    out: list[str] = []
    total = 0
    for block in re.split(r"\n\s*\n", md.strip()):
        b = block.strip()
        if not b or b.startswith("#") or b.startswith(">") or b.startswith("|"):
            continue
        # Remove basic markdown formatting
        b = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", b)
        b = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", b)
        b = re.sub(r"[*_`]+", "", b)
        b = re.sub(r"\s+", " ", b).strip()
        if len(b) < 25:
            continue
        if total + len(b) > max_chars and out:
            break
        out.append(b)
        total += len(b)
        if len(out) >= max_paras:
            break
    return out


def ensure_monthly_og_jpg(article_id: str, hero_src: str) -> str:
    """월호 WebP 일러스트를 SNS 공유용 1200x630 JPG로 변환(이미 최신이면 건너뜀)."""
    if not hero_src or hero_src.startswith("http"):
        return DEFAULT_OG_IMAGE
    src_path = ROOT / hero_src
    if not src_path.is_file():
        return DEFAULT_OG_IMAGE
    OG_DIR.mkdir(parents=True, exist_ok=True)
    dest = OG_DIR / f"{article_id}.jpg"
    try:
        if not dest.is_file() or dest.stat().st_mtime < src_path.stat().st_mtime:
            with Image.open(src_path) as im:
                rgb = im.convert("RGB")
                fitted = ImageOps.fit(rgb, (1200, 630), method=Image.Resampling.LANCZOS, centering=(0.5, 0.45))
                fitted.save(dest, format="JPEG", quality=82, optimize=True, progressive=True)
        return f"{SITE_URL}assets/img/og/{quote(article_id, safe='')}.jpg"
    except Exception:
        return DEFAULT_OG_IMAGE


def render_page(
    *,
    article_id: str,
    kicker: str,
    title: str,
    dek: str,
    date_str: str,
    read_min: int,
    og_image: str,
    preview_img_rel: str | None,
    excerpt_paras: list[str],
    spa_hash: str,
    hub_hash: str,
    hub_label: str,
) -> str:
    canonical = f"{SITE_URL}a/{quote(article_id, safe='')}.html"
    spa_href = f"../index.html{spa_hash}"
    hub_href = f"../index.html{hub_hash}"
    esc = html.escape

    desc = dek.strip() or (excerpt_paras[0][:155] if excerpt_paras else f"{title} — 페어웨이 2026")
    if len(desc) > 160:
        desc = desc[:157].rstrip() + "..."

    ld_json = json.dumps(
        {
            "@context": "https://schema.org",
            "@type": "Article",
            "headline": title,
            "description": desc,
            "datePublished": date_str,
            "image": [og_image],
            "publisher": {"@type": "Organization", "name": "페어웨이 2026 · Fairway 2026"},
            "mainEntityOfPage": {"@type": "WebPage", "@id": canonical},
        },
        ensure_ascii=False,
    ).replace("</", "<\\/")

    hero_html = ""
    if preview_img_rel:
        hero_html = (
            f'      <figure class="hero-frame">\n'
            f'        <img src="{esc(preview_img_rel)}" alt="{esc(title)}" loading="eager" decoding="async" />\n'
            f'      </figure>\n'
        )

    paras_html = "\n".join(f"        <p>{esc(p)}</p>" for p in excerpt_paras)
    if not paras_html:
        paras_html = f"        <p>{esc(desc)}</p>"

    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>{esc(title)} — 페어웨이 2026</title>
  <meta name="description" content="{esc(desc)}" />
  <link rel="canonical" href="{esc(canonical)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="페어웨이 2026" />
  <meta property="og:title" content="{esc(title)}" />
  <meta property="og:description" content="{esc(desc)}" />
  <meta property="og:url" content="{esc(canonical)}" />
  <meta property="og:image" content="{esc(og_image)}" />
  <meta property="og:locale" content="ko_KR" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{esc(title)}" />
  <meta name="twitter:description" content="{esc(desc)}" />
  <meta name="twitter:image" content="{esc(og_image)}" />
  <meta name="theme-color" content="#1b4332" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='6' fill='%231b4332'/%3E%3Cpath d='M9 18V6l8 3.5L9 13' stroke='%23e9d8a6' stroke-width='2.1' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E" />
  <script type="application/ld+json">{ld_json}</script>
  <style>
    :root {{
      color-scheme: light dark;
      --bg: #f7f6f1;
      --surface: #ffffff;
      --ink: #16221c;
      --ink-body: #324038;
      --ink-muted: #586860;
      --primary: #1b4332;
      --accent: #b8964c;
      --border: #d9dfd9;
    }}
    @media (prefers-color-scheme: dark) {{
      :root {{
        --bg: #0f1612;
        --surface: #17211c;
        --ink: #f1f4f1;
        --ink-body: #cfd8d2;
        --ink-muted: #98a89f;
        --primary: #74c69d;
        --accent: #e9d8a6;
        --border: #2a3931;
      }}
    }}
    html.dark {{
      --bg: #0f1612;
      --surface: #17211c;
      --ink: #f1f4f1;
      --ink-body: #cfd8d2;
      --ink-muted: #98a89f;
      --primary: #74c69d;
      --accent: #e9d8a6;
      --border: #2a3931;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
      line-height: 1.75;
      overflow-x: clip;
      word-break: keep-all;
    }}
    .shell {{
      max-width: 740px;
      margin: 0 auto;
      padding: 16px 18px 56px;
    }}
    .home-shelf-bar {{
      display: flex;
      align-items: center;
      margin-bottom: 10px;
    }}
    .home-shelf-link {{
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      padding: 0 16px;
      border-radius: 999px;
      background: var(--surface);
      color: var(--ink);
      border: 1px solid var(--border);
      font-size: 14px;
      font-weight: 700;
      line-height: 1;
      letter-spacing: -0.02em;
      text-decoration: none;
      white-space: nowrap;
    }}
    .home-shelf-link:hover {{
      border-color: var(--primary);
    }}
    .home-shelf-link:focus-visible {{
      outline: 2.5px solid var(--primary);
      outline-offset: 2px;
    }}
    @media print {{
      .home-shelf-bar,
      .home-shelf-link {{
        display: none !important;
      }}
    }}
    .topbar {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 14px;
      margin-bottom: 22px;
      border-bottom: 1px solid var(--border);
    }}
    .brand {{
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: var(--ink);
      text-decoration: none;
      font-weight: 800;
      font-size: 16px;
    }}
    .brand-dot {{
      width: 22px;
      height: 22px;
      border-radius: 6px;
      background: #1b4332;
      color: #e9d8a6;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 800;
    }}
    .hub-link {{
      color: var(--primary);
      text-decoration: none;
      font-size: 13px;
      font-weight: 700;
    }}
    .card {{
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px 20px;
    }}
    .kicker {{
      margin: 0 0 8px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      color: var(--primary);
    }}
    h1 {{
      margin: 0 0 12px;
      font-size: clamp(22px, 4.8vw, 31px);
      line-height: 1.3;
      letter-spacing: -0.02em;
    }}
    .dek {{
      margin: 0 0 14px;
      font-size: 15.5px;
      color: var(--ink-body);
      font-weight: 500;
    }}
    .meta {{
      margin: 0 0 18px;
      font-size: 12.5px;
      color: var(--ink-muted);
    }}
    .hero-frame {{
      margin: 0 0 20px;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid var(--border);
      background: var(--bg);
    }}
    .hero-frame img {{
      display: block;
      width: 100%;
      height: auto;
      aspect-ratio: 16 / 9;
      object-fit: cover;
    }}
    .excerpt p {{
      margin: 0 0 14px;
      font-size: 15.5px;
      color: var(--ink-body);
    }}
    .cta-row {{
      margin-top: 24px;
      padding-top: 18px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }}
    .cta-btn {{
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 12px 20px;
      border-radius: 10px;
      background: #1b4332;
      color: #ffffff;
      text-decoration: none;
      font-weight: 700;
      font-size: 14.5px;
    }}
    .cta-btn:hover {{ opacity: 0.92; }}
    .sub-btn {{
      display: inline-flex;
      align-items: center;
      padding: 10px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      color: var(--ink);
      text-decoration: none;
      font-size: 13.5px;
      font-weight: 600;
    }}
    footer {{
      margin-top: 22px;
      text-align: center;
      font-size: 12px;
      color: var(--ink-muted);
    }}
  </style>
  <script>
    (function () {{
      try {{
        var saved = localStorage.getItem('fairway2026_theme');
        if (saved === 'dark') document.documentElement.classList.add('dark');
      }} catch (_) {{}}
    }})();
  </script>
</head>
<body>
  <div class="shell">
    <nav class="home-shelf-bar" aria-label="대문 이동">
      <a class="home-shelf-link" href="https://crimsontiger84.github.io/" aria-label="Brad's 서재 대문으로 가기">← Brad's 서재</a>
    </nav>
    <header class="topbar">
      <a class="brand" href="../index.html"><span class="brand-dot" aria-hidden="true">F</span>페어웨이 2026</a>
      <a class="hub-link" href="{esc(hub_href)}">{esc(hub_label)} →</a>
    </header>
    <article class="card">
      <p class="kicker">{esc(kicker)}</p>
      <h1>{esc(title)}</h1>
      <p class="dek">{esc(dek)}</p>
      <p class="meta">{esc(date_str[:10])} · 페어웨이 편집부 · 약 {read_min}분 읽기</p>
{hero_html}      <div class="excerpt">
{paras_html}
      </div>
      <div class="cta-row">
        <a class="cta-btn" href="{esc(spa_href)}">전문 읽기 →</a>
        <a class="sub-btn" href="{esc(hub_href)}">{esc(hub_label)}</a>
      </div>
    </article>
    <footer>페어웨이 2026 · 비공식 골프 팬 웹진</footer>
  </div>
</body>
</html>
"""


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    generated_files: set[str] = set()
    monthly_count = 0
    tgl_count = 0

    # 1. Published monthly articles
    idx_path = DATA_DIR / "index.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8"))
    year = int(idx.get("year") or 2026)
    pub_months = [int(m["month"]) for m in idx.get("months", []) if m.get("status") == "published"]

    sec_labels = {
        "cover": "커버 스토리",
        "editor": "에디터 노트",
        "tour": "투어 리포트",
        "industry": "인더스트리",
        "player": "이달의 선수",
        "numbers": "숫자로 보는 이달",
    }

    for m in sorted(pub_months):
        mm = f"{m:02d}"
        af = DATA_DIR / str(year) / f"{mm}.articles.json"
        if not af.is_file():
            continue
        doc = json.loads(af.read_text(encoding="utf-8"))
        for art in doc.get("articles", []):
            aid = str(art.get("id") or "").strip()
            if not aid:
                continue
            title = (art.get("title") or {}).get("ko") or (art.get("title") or {}).get("en") or aid
            dek = (art.get("dek") or {}).get("ko") or (art.get("dek") or {}).get("en") or ""
            body_ko = (art.get("body") or {}).get("ko") or ""
            date_str = str(art.get("date") or f"{year}-{mm}-01")
            read_min = int(art.get("read_min") or 3)
            hero_src = str((art.get("hero") or {}).get("src") or "")
            og_image = ensure_monthly_og_jpg(aid, hero_src)
            preview_rel = f"../{hero_src}" if hero_src and (ROOT / hero_src).is_file() else None
            sec = sec_labels.get(art.get("section", ""), "월간 기사")

            page_html = render_page(
                article_id=aid,
                kicker=f"{year}년 {m}월호 · {sec}",
                title=title,
                dek=dek,
                date_str=date_str,
                read_min=read_min,
                og_image=og_image,
                preview_img_rel=preview_rel,
                excerpt_paras=md_to_excerpt_paragraphs(body_ko),
                spa_hash=f"#/{year}-{mm}/article/{quote(aid, safe='')}",
                hub_hash=f"#/{year}-{mm}",
                hub_label=f"{year}년 {m}월호 목차",
            )
            fname = f"{aid}.html"
            (OUT_DIR / fname).write_text(page_html, encoding="utf-8")
            generated_files.add(fname)
            monthly_count += 1

    # 2. TGL / WTGL articles
    tgl_archive = TGL_DIR / "archive"
    match_to_video: dict[str, str] = {}
    tgl_articles: list[dict] = []
    if tgl_archive.is_dir():
        for tf in sorted(tgl_archive.glob("*.json")):
            doc = json.loads(tf.read_text(encoding="utf-8"))
            for it in doc.get("items", []):
                if it.get("type") == "video" and it.get("match_ref") and it.get("video_id"):
                    match_to_video.setdefault(str(it["match_ref"]), str(it["video_id"]))
                elif it.get("type") == "article":
                    tgl_articles.append(it)

    for it in tgl_articles:
        aid = str(it.get("id") or "").strip()
        if not aid:
            continue
        league = str(it.get("league") or "TGL")
        title = (it.get("headline_ko") or it.get("title") or aid).strip()
        dek = (it.get("dek_ko") or it.get("summary_ko") or "").strip()
        body_ko = str(it.get("body_ko") or "")
        date_str = str(it.get("published_at") or "2026-12-01")
        read_min = int(it.get("read_min") or 3)

        # Share-card image rule (본부장 검수 12/9): official YT thumbnail -> our default OG card.
        # Media photos are never used as share cards: a card cannot carry the "사진: 매체" credit
        # and messengers re-host the image. Media photos appear only inside the webzine with credit.
        vid = match_to_video.get(str(it.get("match_ref") or ""), "")
        if vid:
            og_image = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
            preview_rel = None
        else:
            og_image = DEFAULT_OG_IMAGE
            preview_rel = "../assets/img/og-card.jpg"

        page_html = render_page(
            article_id=aid,
            kicker=f"{league} · 데일리 매거진",
            title=title,
            dek=dek,
            date_str=date_str,
            read_min=read_min,
            og_image=og_image,
            preview_img_rel=preview_rel,
            excerpt_paras=md_to_excerpt_paragraphs(body_ko),
            spa_hash=f"#/tgl/article/{quote(aid, safe='')}",
            hub_hash="#/tgl",
            hub_label="TGL·WTGL 허브",
        )
        fname = f"{aid}.html"
        (OUT_DIR / fname).write_text(page_html, encoding="utf-8")
        generated_files.add(fname)
        tgl_count += 1

    # Remove stale static pages
    for existing in OUT_DIR.glob("*.html"):
        if existing.name not in generated_files:
            existing.unlink()

    print(f"[ARTICLES] static pages={monthly_count + tgl_count} (monthly={monthly_count}, tgl={tgl_count})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
