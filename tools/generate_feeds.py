#!/usr/bin/env python3
"""페어웨이 2026 sitemap.xml 및 rss.xml 생성기 (표준 라이브러리 전용).

사용법: python tools/generate_feeds.py
- sitemap.xml: 공개 월호·아카이브·TGL 화면 (해시 없는 공개 쿼리/루트 주소)
- rss.xml: 월호 기사 + TGL·WTGL 기사 최신 30건
"""
from __future__ import annotations

import json
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
TGL_DIR = DATA_DIR / "tgl"
SITEMAP_PATH = ROOT / "sitemap.xml"
RSS_PATH = ROOT / "rss.xml"

SITE_URL = "https://crimsontiger84.github.io/golf-monthly-2026/"
KST = timezone(timedelta(hours=9))
RSS_LIMIT = 30

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass


def parse_dt(raw: str) -> datetime:
    text = (raw or "").strip()
    if not text:
        return datetime.now(KST)
    try:
        if "T" in text:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
            return dt.astimezone(KST) if dt.tzinfo else dt.replace(tzinfo=KST)
        return datetime.fromisoformat(text[:10]).replace(hour=9, minute=0, tzinfo=KST)
    except ValueError:
        return datetime.now(KST)


def collect_published_months() -> tuple[int, list[int]]:
    idx_path = DATA_DIR / "index.json"
    if not idx_path.is_file():
        return 2026, []
    idx = json.loads(idx_path.read_text(encoding="utf-8"))
    year = int(idx.get("year") or 2026)
    months = [
        int(m["month"])
        for m in idx.get("months", [])
        if isinstance(m, dict) and m.get("status") != "planned"
    ]
    return year, sorted(months, reverse=True)


def collect_articles(year: int, months: list[int]) -> list[dict]:
    items: list[dict] = []

    # 1. 공개 월호 기사
    for m in months:
        mm = f"{m:02d}"
        af = DATA_DIR / str(year) / f"{mm}.articles.json"
        if not af.is_file():
            continue
        doc = json.loads(af.read_text(encoding="utf-8"))
        for art in doc.get("articles", []):
            aid = str(art.get("id") or "").strip()
            if not aid:
                continue
            title_obj = art.get("title") or {}
            dek_obj = art.get("dek") or {}
            title = title_obj.get("ko") or title_obj.get("en") or aid
            desc = dek_obj.get("ko") or dek_obj.get("en") or ""
            date_str = str(art.get("date") or f"{year}-{mm}-01")
            dt = parse_dt(date_str)
            items.append(
                {
                    "id": aid,
                    "guid": f"fairway:monthly:{aid}",
                    "title": title,
                    "link": f"{SITE_URL}a/{quote(aid, safe='')}.html",
                    "lastmod": date_str[:10],
                    "pub_dt": dt,
                    "sort_key": (dt.isoformat(), 1, -int(art.get("order") or 99)),
                    "category": f"페어웨이 {year}년 {m}월호",
                    "description": desc,
                }
            )

    # 2. TGL·WTGL 기사
    tgl_archive = TGL_DIR / "archive"
    if tgl_archive.is_dir():
        for tf in sorted(tgl_archive.glob("*.json")):
            try:
                doc = json.loads(tf.read_text(encoding="utf-8"))
            except Exception:
                continue
            for it in doc.get("items", []):
                if it.get("type") != "article":
                    continue
                aid = str(it.get("id") or "").strip()
                if not aid:
                    continue
                title = (it.get("headline_ko") or it.get("title") or aid).strip()
                desc = (it.get("dek_ko") or it.get("summary_ko") or it.get("summary_en") or "").strip()
                raw_pub = str(it.get("published_at") or "")
                dt = parse_dt(raw_pub)
                league = str(it.get("league") or "TGL")
                items.append(
                    {
                        "id": aid,
                        "guid": f"fairway:tgl:{aid}",
                        "title": title,
                        "link": f"{SITE_URL}a/{quote(aid, safe='')}.html",
                        "lastmod": raw_pub[:10] or dt.strftime("%Y-%m-%d"),
                        "pub_dt": dt,
                        "sort_key": (dt.isoformat(), 2, 0),
                        "category": league,
                        "description": desc,
                    }
                )

    items.sort(key=lambda x: x["sort_key"], reverse=True)
    return items


def generate_sitemap(year: int, months: list[int], latest_tgl_date: str, all_articles: list[dict]) -> int:
    ns = "http://www.sitemaps.org/schemas/sitemap/0.9"
    ET.register_namespace("", ns)
    urlset = ET.Element(f"{{{ns}}}urlset")

    def add_url(loc: str, lastmod: str, changefreq: str, priority: str) -> None:
        u = ET.SubElement(urlset, f"{{{ns}}}url")
        ET.SubElement(u, f"{{{ns}}}loc").text = loc
        ET.SubElement(u, f"{{{ns}}}lastmod").text = lastmod
        ET.SubElement(u, f"{{{ns}}}changefreq").text = changefreq
        ET.SubElement(u, f"{{{ns}}}priority").text = priority

    today_str = latest_tgl_date or datetime.now(KST).strftime("%Y-%m-%d")
    add_url(SITE_URL, today_str, "daily", "1.0")
    add_url(f"{SITE_URL}?view=tgl", today_str, "daily", "0.9")
    add_url(f"{SITE_URL}?view=archive", today_str, "weekly", "0.8")
    count = 3

    for m in months:
        mm = f"{m:02d}"
        af = DATA_DIR / str(year) / f"{mm}.articles.json"
        lastmod = f"{year}-{mm}-01"
        if af.is_file():
            try:
                arts = json.loads(af.read_text(encoding="utf-8")).get("articles", [])
                dates = [str(a.get("date") or "")[:10] for a in arts if a.get("date")]
                if dates:
                    lastmod = max(dates)
            except Exception:
                pass
        add_url(f"{SITE_URL}?issue={year}-{mm}", lastmod, "monthly", "0.8")
        count += 1

    # 기사별 정적 페이지 (a/<id>.html)
    for art in all_articles:
        if (ROOT / "a" / f"{art['id']}.html").is_file():
            add_url(art["link"], art["lastmod"], "monthly", "0.7")
            count += 1

    ET.indent(urlset, space="  ")
    xml_bytes = ET.tostring(urlset, encoding="utf-8", xml_declaration=True)
    SITEMAP_PATH.write_bytes(xml_bytes + b"\n")
    return count


def generate_rss(articles: list[dict]) -> int:
    atom_ns = "http://www.w3.org/2005/Atom"
    ET.register_namespace("atom", atom_ns)
    rss = ET.Element("rss", {"version": "2.0"})
    channel = ET.SubElement(rss, "channel")

    ET.SubElement(channel, "title").text = "페어웨이 2026 · Fairway 2026"
    ET.SubElement(channel, "link").text = SITE_URL
    ET.SubElement(channel, "description").text = "PGA·LPGA·KPGA·KLPGA 월간 골프 웹진과 TGL·WTGL 데일리 하이라이트"
    ET.SubElement(channel, "language").text = "ko"

    atom_link = ET.SubElement(channel, f"{{{atom_ns}}}link")
    atom_link.set("href", f"{SITE_URL}rss.xml")
    atom_link.set("rel", "self")
    atom_link.set("type", "application/rss+xml")

    build_dt = articles[0]["pub_dt"] if articles else datetime.now(KST)
    ET.SubElement(channel, "lastBuildDate").text = format_datetime(build_dt)

    for art in articles:
        item = ET.SubElement(channel, "item")
        ET.SubElement(item, "title").text = art["title"]
        ET.SubElement(item, "link").text = art["link"]
        guid = ET.SubElement(item, "guid", {"isPermaLink": "false"})
        guid.text = art["guid"]
        ET.SubElement(item, "pubDate").text = format_datetime(art["pub_dt"])
        ET.SubElement(item, "category").text = art["category"]
        ET.SubElement(item, "description").text = art["description"]

    ET.indent(rss, space="  ")
    xml_bytes = ET.tostring(rss, encoding="utf-8", xml_declaration=True)
    RSS_PATH.write_bytes(xml_bytes + b"\n")
    return len(articles)


def main() -> int:
    year, months = collect_published_months()
    latest_tgl = ""
    status_path = TGL_DIR / "status.json"
    if status_path.is_file():
        try:
            st = json.loads(status_path.read_text(encoding="utf-8"))
            latest_tgl = str(st.get("updated_at") or "")[:10]
        except Exception:
            pass

    all_articles = collect_articles(year, months)
    sm_count = generate_sitemap(year, months, latest_tgl, all_articles)
    rss_count = generate_rss(all_articles[:RSS_LIMIT])
    print(f"[FEEDS] fairway sitemap={sm_count} URLs, rss={rss_count} items (published months={len(months)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
