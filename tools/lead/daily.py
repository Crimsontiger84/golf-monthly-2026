"""오늘의 핵심 작성 (tools/tgl/daily.py가 매일 호출, 단독 실행도 가능).

대표 결정 2026-12-29(C안): 첫 화면 맨 위에 그날의 핵심 글 1편.
- 새 기사가 없으면 건너뛰고 직전 글을 그대로 둔다.
- 엮을 소식이 둘 이상이면 종합(synthesis), 하나뿐이면 그 기사 한 편(single).
- 실패하면 data/lead만 되돌린다. TGL 갱신·배포는 막지 않는다.
사용법: python tools/lead/daily.py [--dry] [--force]   마지막 줄: LEAD ok|skip|fail 사유
"""
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone

from common import LEAD, ROOT, load_articles, load_leads, load_videos

COMPANY = ROOT.parents[1]
PY = sys.executable
NOW = datetime.now(timezone(timedelta(hours=9)))
DAY = NOW.strftime("%Y-%m-%d")
RAW = ROOT / "raw" / "lead"
TASKS = COMPANY / "bridge" / "agent_tasks"
RID = "04_planner"
TIMEOUT = 1800
DRAFT = RAW / f"draft_{DAY}.json"


def olog(status, msg):
    subprocess.run([PY, str(COMPANY / "bridge" / "office_log.py"), RID, status, msg], cwd=COMPANY)


def end(state, why):
    print(f"LEAD {state} {why}")
    if state != "skip":
        olog("DONE" if state == "ok" else "REJECTED", f"오늘의 핵심 {why}")
    sys.exit(1 if state == "fail" else 0)


def delegate(prompt):
    tid = f"{datetime.now():%Y%m%d_%H%M%S_%f}_{RID}"
    task, result, done = (TASKS / f"{tid}.{x}" for x in ("task.md", "result.md", "done"))
    rel = lambda p: p.relative_to(COMPANY).as_posix()  # noqa: E731
    task.write_text(f"# 에이전트 작업 {tid}\n\n- 역할: `roles/{RID}.md` 참고(출력 형식은 아래 지시 우선)\n- 웹 검색: 불필요\n"
                    f"- 결과 저장: `{rel(result)}` (3줄 이내 보고)\n- 완료 신호: 결과 저장 후 `{rel(done)}` 생성\n\n"
                    f"## 지시\n\n{prompt}\n", encoding="utf-8")
    t0 = time.time()
    while not done.exists():
        if time.time() - t0 > TIMEOUT:
            done.write_text("cancelled: timeout", encoding="utf-8")
            return False
        time.sleep(5)
    return True


def save(item):
    """초안 한 편을 월 파일과 index.json에 반영(같은 날이면 교체)."""
    f = LEAD / f"{item['date'][:7]}.json"
    old = json.loads(f.read_text(encoding="utf-8"))["items"] if f.exists() else []
    items = sorted([i for i in old if i["id"] != item["id"]] + [item], key=lambda i: i["id"], reverse=True)
    f.write_text(json.dumps({"items": items}, ensure_ascii=False, indent=1), encoding="utf-8")
    leads = load_leads()
    (LEAD / "index.json").write_text(json.dumps(
        {"latest": max(i["id"] for i in leads), "months": sorted({i["date"][:7] for i in leads}, reverse=True)},
        ensure_ascii=False, indent=1), encoding="utf-8")


def apply_draft(before):
    for name in {p.name for p in LEAD.glob("*.json")} - set(before):
        (LEAD / name).unlink()
    for name, text in before.items():
        (LEAD / name).write_text(text, encoding="utf-8")
    try:
        item = json.loads(DRAFT.read_text(encoding="utf-8"))
        if item.get("date") != DAY:
            return False, f"date가 오늘({DAY})이 아님"
        item["published_at"] = NOW.isoformat(timespec="seconds")
        save(item)
    except Exception as x:  # noqa: BLE001
        return False, f"초안 형식 오류: {type(x).__name__} {x}"
    r = subprocess.run([PY, str(ROOT / "tools/lead/validate.py")], capture_output=True, text=True, encoding="utf-8")
    return r.returncode == 0, r.stdout + r.stderr


def main():
    RAW.mkdir(parents=True, exist_ok=True)
    leads, week = load_leads(), (NOW - timedelta(days=7)).strftime("%Y-%m-%d")
    if any(i["date"] == DAY for i in leads) and "--force" not in sys.argv:
        end("skip", "오늘 글이 이미 있음")
    used = {r for i in leads if i["date"] != DAY for r in i["refs"]}
    cands = sorted((a for a in load_articles().values() if week <= a["date"] <= DAY and a.get("section") not in ("editor", "numbers")),
                   key=lambda a: a["date"], reverse=True)
    for a in cands:
        a["new"] = a["id"] not in used
    if not any(a["new"] for a in cands):
        end("skip", "새 기사 없음 — 직전 글 유지")
    vids = [{"video_id": k, "date": v["published_at"][:10], "title": v["title"]} for k, v in load_videos().items()
            if week <= v["published_at"][:10] <= DAY]
    cf = RAW / f"candidates_{DAY}.json"
    cf.write_text(json.dumps({"articles": cands, "videos": vids}, ensure_ascii=False, indent=1), encoding="utf-8")
    if "--dry" in sys.argv:
        end("skip", f"dry: 후보 {len(cands)}편(새 기사 {sum(a['new'] for a in cands)}), 영상 {len(vids)}")
    prompt = (ROOT / "tools/lead/prompt.md").read_text(encoding="utf-8")
    prompt += (f"\n\n## 오늘 실행 정보\n- 오늘 날짜: {DAY}\n- 후보 파일: `projects/golf-monthly-2026/raw/lead/{cf.name}`\n"
               f"- 초안 저장: `projects/golf-monthly-2026/raw/lead/{DRAFT.name}`\n"
               f"- 최근 제목(비슷하게 쓰지 말 것): {[i['title']['ko'] for i in sorted(leads, key=lambda i: i['id'])[-5:]]}\n")
    before = {p.name: p.read_text(encoding="utf-8") for p in LEAD.glob("*.json")}
    DRAFT.unlink(missing_ok=True)
    olog("WORKING", "오늘의 핵심 글 작성(Antigravity 위임)")
    ok, out = False, "Antigravity 응답 없음"
    if delegate(prompt):
        ok, out = apply_draft(before)
        if not ok and delegate(f"`projects/golf-monthly-2026/raw/lead/{DRAFT.name}` 초안이 검증에 실패했다. 아래 오류만 고쳐 같은 파일에 저장하라. "
                               f"원래 규칙은 `projects/golf-monthly-2026/tools/lead/prompt.md`. 다른 파일 수정 금지.\n\n```\n{out[-2000:]}\n```"):
            ok, out = apply_draft(before)
    if not ok:
        for p in LEAD.glob("*.json"):
            if p.name not in before:
                p.unlink()
        for n, t in before.items():
            (LEAD / n).write_text(t, encoding="utf-8")
        end("fail", "실패(직전 글 유지): " + " ".join(out.split())[-300:])
    end("ok", f"작성 완료 lead-{DAY}")


if __name__ == "__main__":
    main()
