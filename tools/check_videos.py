"""하이라이트 영상 검증·기록: YouTube Data API v3 videos.list(50개 묶음, 자동 oEmbed 대체)로
(1) 존재·공개 (2) 퍼가기 허용 (3) 공식 채널 여부를 확인해 대회 데이터에 기록한다.
사용법: python tools/check_videos.py raw/videos.json [--dry] [--no-yt-api]
"""
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent.parent
TOOLS_DIR = ROOT / "tools"
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))
from url_cache import fetch_youtube_videos_batch, load_youtube_api_key  # noqa: E402

OFFICIAL = re.compile(r"^(PGA TOUR|LPGA Tour|LPGA|Masters|The Masters|KPGA.*|KLPGA.*|SBS ?Golf.*|SBS골프.*|JTBC ?GOLF.*|Golf Channel|NBC Sports|CBS Sports Golf|CBS Sports|ESPN|GOLF|Golf Digest|TGL|LPGA Tour Korea|코리안투어.*|한국프로골프협회.*|한국여자프로골프협회.*)$", re.I)


def oembed(vid):
    url = f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={vid}&format=json"
    try:
        return 200, json.loads(urllib.request.urlopen(url, timeout=15).read())
    except urllib.error.HTTPError as e:
        return e.code, None
    except Exception:
        return 0, None


args = sys.argv[1:]
dry_run = "--dry" in args
no_yt_api = "--no-yt-api" in args
pos_args = [a for a in args if not a.startswith("--")]
if not pos_args:
    print("사용법: python tools/check_videos.py <videos.json> [--dry] [--no-yt-api]")
    sys.exit(2)

vids = json.loads(Path(pos_args[0]).read_text(encoding="utf-8"))["videos"]
valid_ids = [
    v["youtube_id"]
    for v in vids
    if isinstance(v.get("youtube_id"), str) and re.fullmatch(r"[A-Za-z0-9_-]{11}", v["youtube_id"])
]

api_key = "" if no_yt_api else load_youtube_api_key(ROOT.parents[1])
yt_batch, api_calls, use_api, err_reason = ({}, 0, False, "disabled")
if api_key and valid_ids:
    yt_batch, api_calls, use_api, err_reason = fetch_youtube_videos_batch(valid_ids, api_key)
    if use_api:
        print(f"YouTube API v3 배치 확인: {len(set(valid_ids))}건 → {api_calls}회 호출")
    else:
        print(f"YouTube API v3 불가({err_reason}) → oEmbed 방식으로 자동 대체")
else:
    print("YouTube API 키 없음/비활성 → oEmbed 방식으로 확인")

ok = {}
oembed_calls = 0
for v in vids:
    vid = v.get("youtube_id")
    if not vid or not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid):
        print(f"SKIP {v['event_id']}: 영상 없음/ID 형식 오류")
        continue
    if use_api:
        meta = yt_batch.get(vid)
        if meta is None:
            print(f"FAIL {v['event_id']}: {vid} 없음/비공개")
            continue
        if meta.get("privacy_status") != "public":
            print(f"FAIL {v['event_id']}: {vid} 비공개({meta.get('privacy_status')})")
            continue
        if meta.get("embeddable") is False:
            print(f"FAIL {v['event_id']}: {vid} 퍼가기 금지")
            continue
        ch = meta.get("channel_title", "")
        title = meta.get("title", "")
    else:
        oembed_calls += 1
        code, meta = oembed(vid)
        if code != 200:
            why = {401: "퍼가기 금지", 403: "퍼가기 금지", 404: "없음/비공개"}.get(code, f"HTTP {code}")
            print(f"FAIL {v['event_id']}: {vid} {why}")
            continue
        ch = meta.get("author_name", "")
        title = meta.get("title", "")
    if not OFFICIAL.match(ch.strip()):
        print(f"FAIL {v['event_id']}: 비공식 채널 '{ch}' — {title[:50]}")
        continue
    ok[v["event_id"]] = {"youtube_id": vid, "title": title, "channel": ch,
                         "kind": v.get("kind", "tournament"), "url": f"https://www.youtube.com/watch?v={vid}"}
    print(f"OK   {v['event_id']}: [{ch}] {title[:60]}")

if not dry_run:
    for f in sorted((ROOT / "data" / "2026").glob("[0-9][0-9].json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        for e in d["events"]:
            if e["id"] in ok:
                e["video"] = ok[e["id"]]
        f.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")

mode_str = f"api({api_calls}회)" if use_api else f"oembed({oembed_calls}회)"
print(f"\n검증 통과 {len(ok)} / {len(vids)} [{mode_str}]{' (dry-run)' if dry_run else ''}")
