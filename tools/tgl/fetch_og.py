"""TGL·WTGL 기사의 원문(read_url) 언론 기사 대표 이미지(og:image) 주소를 media_image에 기록한다.
이미지 파일은 저장하지 않는다(언론사 서버에서 직접 불러오기, 출처 표기). 대표 승인 2026-12-07(이미지 3순위).
사용법: python tools/tgl/fetch_og.py [--all]   (--all: 이미 있는 항목도 다시 확인)
"""
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

import re
import urllib.request
from urllib.parse import urljoin

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"}
SKIP = re.compile(r"/bundles/|/common/|logo|default|placeholder", re.I)  # 월호 도구(tools/fetch_og.py)와 같은 규칙


def og(url):
    try:
        html = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=15).read(400000).decode("utf-8", "ignore")
    except Exception:  # noqa: BLE001
        return None
    for pat in (r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)',
                r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image'):
        m = re.search(pat, html)
        if m:
            img = urljoin(url, m.group(1).replace("&amp;", "&"))
            return img if img.startswith("https://") and not SKIP.search(img) else None
    return None


sys.stdout.reconfigure(encoding="utf-8")
ARCH = Path(__file__).resolve().parents[2] / "data" / "tgl" / "archive"
ALL = "--all" in sys.argv


def credit(it):
    ru = it["read_url"]
    for s in it.get("sources") or []:
        if s.get("url") == ru and s.get("name"):
            return s["name"].split(" (")[0][:60]
    return urlparse(ru).netloc.removeprefix("www.")[:60]


found = missing = 0
for f in sorted(ARCH.glob("*.json")):
    d = json.loads(f.read_text(encoding="utf-8"))
    changed = False
    for it in d["items"]:
        if it.get("type") != "article" or not it.get("read_url"):
            continue
        if it.get("media_image") and not ALL and it["media_image"].get("link") == it["read_url"]:
            continue
        img = og(it["read_url"])
        new = {"url": img, "credit": credit(it), "link": it["read_url"]} if img else None
        if new != it.get("media_image"):
            it["media_image"] = new
            changed = True
        found += bool(img)
        missing += not img
    if changed:
        f.write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"media_image 기록 {found}건, 대표 이미지 없음 {missing}건")
