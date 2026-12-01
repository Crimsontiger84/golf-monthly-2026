"""출처 기사의 공유용 대표 이미지(og:image) 주소를 기사 데이터에 기록한다. 이미지는 저장하지 않는다(링크 미리보기용).
사용법: python tools/fetch_og.py data/2026/04.articles.json
"""
import concurrent.futures as cf
import json
import re
import sys
import urllib.request
from pathlib import Path
from urllib.parse import urljoin

sys.stdout.reconfigure(encoding="utf-8")
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"}
SKIP = re.compile(r"/bundles/|/common/|logo|default|placeholder", re.I)  # 사이트 공통 로고·기본 이미지는 제외


def og(url):
    try:
        html = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=15).read(400000).decode("utf-8", "ignore")
    except Exception:
        return None
    for pat in (r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)',
                r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image'):
        m = re.search(pat, html)
        if m:
            img = urljoin(url, m.group(1).replace("&amp;", "&"))
            return img if img.startswith("https://") and not SKIP.search(img) else None
    return None


path = Path(sys.argv[1])
d = json.loads(path.read_text(encoding="utf-8"))
srcs = [s for a in d["articles"] for s in a["sources"]]
with cf.ThreadPoolExecutor(8) as ex:
    found = dict(zip({s["url"] for s in srcs}, ex.map(og, {s["url"] for s in srcs})))
for s in srcs:
    if found.get(s["url"]):
        s["image"] = found[s["url"]]
    else:
        s.pop("image", None)
path.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"대표 이미지 있음 {sum(1 for s in srcs if s.get('image'))} / 출처 {len(srcs)}")
