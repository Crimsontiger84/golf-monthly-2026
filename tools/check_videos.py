"""하이라이트 영상 검증·기록: YouTube oEmbed로 (1) 존재·공개 (2) 퍼가기 허용 (3) 공식 채널 여부를 확인해 대회 데이터에 기록한다.
사용법: python tools/check_videos.py raw/videos.json   ({"videos":[{event_id, youtube_id, ...}]})
"""
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent.parent
OFFICIAL = re.compile(r"^(PGA TOUR|LPGA Tour|LPGA|Masters|The Masters|KPGA.*|KLPGA.*|SBS ?Golf.*|SBS골프.*|JTBC ?GOLF.*|Golf Channel|NBC Sports|CBS Sports Golf|CBS Sports|ESPN|GOLF|Golf Digest|TGL|LPGA Tour Korea|코리안투어.*|한국프로골프협회.*|한국여자프로골프협회.*)$", re.I)


def oembed(vid):
    url = f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={vid}&format=json"
    try:
        return 200, json.loads(urllib.request.urlopen(url, timeout=15).read())
    except urllib.error.HTTPError as e:
        return e.code, None
    except Exception:
        return 0, None


vids = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))["videos"]
ok = {}
for v in vids:
    vid = v.get("youtube_id")
    if not vid or not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid):
        print(f"SKIP {v['event_id']}: 영상 없음/ID 형식 오류")
        continue
    code, meta = oembed(vid)
    if code != 200:
        why = {401: "퍼가기 금지", 403: "퍼가기 금지", 404: "없음/비공개"}.get(code, f"HTTP {code}")
        print(f"FAIL {v['event_id']}: {vid} {why}")
        continue
    ch = meta.get("author_name", "")
    if not OFFICIAL.match(ch.strip()):
        print(f"FAIL {v['event_id']}: 비공식 채널 '{ch}' — {meta.get('title', '')[:50]}")
        continue
    ok[v["event_id"]] = {"youtube_id": vid, "title": meta.get("title", ""), "channel": ch,
                         "kind": v.get("kind", "tournament"), "url": f"https://www.youtube.com/watch?v={vid}"}
    print(f"OK   {v['event_id']}: [{ch}] {meta.get('title', '')[:60]}")

for f in sorted((ROOT / "data" / "2026").glob("[0-9][0-9].json")):
    d = json.loads(f.read_text(encoding="utf-8"))
    for e in d["events"]:
        if e["id"] in ok:
            e["video"] = ok[e["id"]]
    f.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"\n검증 통과 {len(ok)} / {len(vids)}")
