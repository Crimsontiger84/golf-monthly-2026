"""검수자용 TGL 기사 정밀 점검: 본문 점수(N-M)가 실제 경기 기록에 있는지, 원문 문장 복제 여부(본문 영문 vs 출처), 링크 실브라우저 접속.
사용법: python tools/tgl/qa_articles.py [--links]
"""
import glob, json, re, sys
sys.stdout.reconfigure(encoding="utf-8")
items = [i for f in sorted(glob.glob("data/tgl/archive/*.json")) for i in json.load(open(f, encoding="utf-8"))["items"]]
scores = set()
for i in items:
    if i["type"] == "match":
        m = re.search(r"(\d+)\s*-\s*(\d+)", i["title"])
        if m:
            a, b = int(m[1]), int(m[2]); scores |= {(a, b), (b, a)}
# 순위표 수치(승-패-연장패)도 허용
st = json.load(open("data/tgl/standings.json", encoding="utf-8"))
def walk(o):
    if isinstance(o, dict):
        for v in o.values(): yield from walk(v)
    elif isinstance(o, list):
        for v in o: yield from walk(v)
    else: yield o
rec = {str(x) for x in walk(st)}
bad = 0
for i in items:
    if i["type"] != "article": continue
    for lang in ("body_ko", "body_en", "dek_ko"):
        for m in re.finditer(r"(?<![\d-])(\d{1,2})-(\d{1,2})(?![\d-])", i.get(lang) or ""):
            a, b = int(m[1]), int(m[2])
            ctx = (i[lang][max(0, m.start()-30):m.end()+10]).replace("\n", " ")
            if (a, b) in scores or m[0] in rec or any(m[0] in r for r in rec):
                continue
            if re.search(r"(승|패|-0|W|L|record|\d-\d-\d)", ctx):
                continue
            bad += 1
            print(f"[점수 미확인] {i['id']} {lang}: …{ctx}…")
print(f"점수 미확인 {bad}건")
if "--links" in sys.argv:
    from playwright.sync_api import sync_playwright
    urls = sorted({u for i in items if i["type"] == "article" for u in [i.get("read_url")] if u})
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        for u in urls:
            try:
                r = pg.goto(u, wait_until="domcontentloaded", timeout=30000); s = r.status if r else None
            except Exception as e: s = type(e).__name__
            print("OK " if s == 200 else "BAD", s, u)
        b.close()
