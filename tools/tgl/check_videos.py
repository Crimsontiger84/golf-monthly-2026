"""아카이브 영상 중 삭제·비공개된 것(썸네일 404)을 data/tgl/unavailable.json에 기록한다.
화면은 이 목록의 video_id를 숨긴다. 아카이브(append-only)는 건드리지 않는다.
404=사라짐, 200=정상(목록에서 제거), 그 외·네트워크 오류=직전 상태 유지.
"""
import json
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
TGL = Path(__file__).resolve().parents[2] / "data" / "tgl"
OUT = TGL / "unavailable.json"


def status(vid):
    try:
        req = urllib.request.Request(f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg", method="HEAD")
        return urllib.request.urlopen(req, timeout=10).status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:  # noqa: BLE001
        return None


ids = sorted({it["video_id"] for f in (TGL / "archive").glob("*.json")
              for it in json.loads(f.read_text(encoding="utf-8"))["items"] if it.get("video_id")})
old = set(json.loads(OUT.read_text(encoding="utf-8"))["video_ids"]) if OUT.exists() else set()
with ThreadPoolExecutor(8) as ex:
    st = dict(zip(ids, ex.map(status, ids)))
gone = [v for v in ids if st[v] == 404 or (st[v] != 200 and v in old)]
if not OUT.exists() or set(gone) != old:
    OUT.write_text(json.dumps({"video_ids": gone}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"영상 {len(ids)}건 확인, 사라진 영상 {len(gone)}건: {', '.join(gone) or '-'}"
      f" (확인 불가 {sum(s not in (200, 404) for s in st.values())}건)")
