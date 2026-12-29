"""오늘의 핵심(첫 화면 상단 글) 공용: 우리 기사 불러오기·경로."""
import json
import subprocess
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
LEAD = DATA / "lead"


def read(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def committed(rel):
    """검수·배포된 판(HEAD). 일요일 밤 만든 미검수 월호 기사가 첫 화면에 쓰이지 않게 한다."""
    r = subprocess.run(["git", "show", f"HEAD:{rel}"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    return json.loads(r.stdout) if r.returncode == 0 else None


def load_leads():
    items = []
    for f in sorted(LEAD.glob("????-??.json")):
        items += read(f).get("items", [])
    return items


def load_articles():
    """우리가 쓴 기사 전부: id -> {id, date, league, title, ko, en}. 월호는 공개·제작 중인 달의 배포된 판만."""
    out = {}
    for f in sorted((DATA / "tgl" / "archive").glob("*.json")):
        for i in read(f)["items"]:
            if i.get("type") == "article" and i.get("body_ko"):
                out[i["id"]] = {"id": i["id"], "date": i["published_at"][:10], "league": i.get("league"),
                                "title": i.get("headline_ko") or i.get("title"),
                                "ko": f"{i.get('headline_ko') or ''}\n{i.get('dek_ko') or ''}\n{i['body_ko']}",
                                "en": f"{i.get('title') or ''}\n{i.get('dek_en') or ''}\n{i.get('body_en') or ''}"}
    idx = committed("data/index.json")
    for m in idx["months"]:
        doc = None if m["status"] == "planned" else committed(f"data/{idx['year']}/{m['month']:02d}.articles.json")
        for a in (doc or {}).get("articles", []):
            t, d, b = a["title"], a["dek"], a["body"]
            out[a["id"]] = {"id": a["id"], "date": a["date"], "league": a.get("tour"), "section": a["section"],
                            "title": t["ko"], "ko": f"{t['ko']}\n{d['ko']}\n{b['ko']}",
                            "en": f"{t['en']}\n{d['en']}\n{b['en']}",
                            "image": (a.get("hero") or {}).get("src")}
    return out


def load_videos():
    return {i["video_id"]: i for f in sorted((DATA / "tgl" / "archive").glob("*.json"))
            for i in read(f)["items"] if i.get("type") == "video" and i.get("video_id")}
