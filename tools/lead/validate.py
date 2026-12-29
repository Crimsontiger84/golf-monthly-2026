"""오늘의 핵심 검증. 핵심 규칙: 본문의 모든 숫자는 엮은 우리 기사에 실제로 있어야 한다.
사용법: python tools/lead/validate.py   (오류가 있으면 종료 코드 1)
"""
import re
import sys

from common import LEAD, ROOT, load_articles, load_leads, load_videos, read

NUM = re.compile(r"\d+(?:[.,]\d+)*")


def nums(s):
    return {n.replace(",", "") for n in NUM.findall(s or "")}


def check(it, arts, vids):
    e, w = [], str(it.get("id"))
    d = str(it.get("date", ""))
    if not re.fullmatch(r"\d{4}-\d\d-\d\d", d) or w != f"lead-{d}":
        e.append(f"{w}: id는 lead-<date> 형식")
    if it.get("mode") not in ("single", "synthesis"):
        e.append(f"{w}: mode는 single 또는 synthesis")
    for k in ("title", "dek", "body"):
        v = it.get(k)
        if not isinstance(v, dict) or not all(isinstance(v.get(x), str) and v[x].strip() for x in ("ko", "en")):
            e.append(f"{w}.{k}: ko/en 필요")
            return e
    if not 10 <= len(it["title"]["ko"]) <= 45:
        e.append(f"{w}: 한국어 제목 {len(it['title']['ko'])}자(10~45)")
    if not 40 <= len(it["dek"]["ko"]) <= 140:
        e.append(f"{w}: 한국어 도입 {len(it['dek']['ko'])}자(40~140)")
    if not 350 <= len(it["body"]["ko"]) <= 1200:
        e.append(f"{w}: 한국어 본문 {len(it['body']['ko'])}자(350~1200)")
    if not 2 <= it["body"]["ko"].count("## ") <= 4:
        e.append(f"{w}: 소제목 2~4개")
    refs = it.get("refs") or []
    for r in refs:
        if r not in arts:
            e.append(f"{w}: 없는 기사 {r}")
        elif arts[r]["date"] > d:
            e.append(f"{w}: 게시일 이후 기사 {r}")
    if len(set(refs)) < (2 if it.get("mode") == "synthesis" else 1):
        e.append(f"{w}: 엮은 기사 수 부족")
    pts = it.get("points") or []
    if len(pts) != 3:
        e.append(f"{w}: 요점은 3개")
    for p in pts:
        t = p.get("text") or {}
        if not t.get("ko") or not t.get("en") or len(t["ko"]) > 32:
            e.append(f"{w}: 요점 문구 오류(한국어 32자 이내, 영어 필수): {t.get('ko')}")
        if p.get("ref") not in refs:
            e.append(f"{w}: 요점 ref가 refs에 없음 {p.get('ref')}")
    src = [arts[r] for r in refs if r in arts]
    for lang in ("ko", "en"):
        text = "\n".join([it["title"][lang], it["dek"][lang], it["body"][lang]] + [(p.get("text") or {}).get(lang, "") for p in pts])
        # 영어 기사에 없는 값이라도 한국어 기사에 있으면 인정
        known = set().union(*[nums(a["ko"]) | nums(a["en"]) for a in src]) if src else set()
        bad = sorted(nums(text) - known)
        if bad:
            e.append(f"{w}.{lang}: 엮은 기사에 없는 숫자 {bad}")
    img = it.get("image") or {}
    if img.get("kind") == "youtube":
        if img.get("video_id") not in vids:
            e.append(f"{w}: 아카이브에 없는 영상 {img.get('video_id')}")
    elif img.get("kind") == "local":
        s = str(img.get("src"))
        if s not in {a.get("image") for a in src} or not (ROOT / s).is_file():
            e.append(f"{w}: 사진은 엮은 월호 기사의 대표 이미지만 {s}")
    else:
        e.append(f"{w}: image.kind는 youtube 또는 local")
    if not (img.get("credit") or {}).get("ko") or not (img.get("credit") or {}).get("en"):
        e.append(f"{w}: 사진 출처 표기 필요")
    return e


def main():
    arts, vids, items, errs = load_articles(), load_videos(), load_leads(), []
    for f in LEAD.glob("????-??.json"):
        errs += [f"{f.name}: {i.get('id')} 다른 달 항목" for i in read(f)["items"] if str(i.get("date"))[:7] != f.stem]
    ids = [i.get("id") for i in items]
    if len(ids) != len(set(ids)):
        errs.append("중복 id")
    for i in items:
        errs += check(i, arts, vids)
    idx = read(LEAD / "index.json")
    if ids and idx.get("latest") != max(ids):
        errs.append(f"index.json latest={idx.get('latest')} (기대 {max(ids)})")
    if idx.get("months") != sorted({i["date"][:7] for i in items}, reverse=True):
        errs.append("index.json months 불일치")
    print(f"오늘의 핵심: {len(items)}편, 최신 {idx.get('latest')}, 오류 {len(errs)}건")
    for x in errs:
        print("  -", x)
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
