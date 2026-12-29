"""TGL·WTGL 일일 갱신 파이프라인 (매일 07:00 KST, Windows 작업 스케줄러).

1) 공식 사이트 캡처(screenshot.py)  2) 공식 유튜브 RSS로 새 영상 후보 수집
3) Antigravity에 갱신 위임(bridge, 타임아웃)  4) 경로 가드·검증(실패 시 1회 수정 위임)
5) 통과하면 deploy.py로 배포, 실패하면 변경 되돌리고 raw/tgl/last_run.json에 기록
   → 08:30 Claude 점검 작업이 실패를 보면 직접 처리(토큰 조율 원칙: Antigravity 기본, 실패 시 Claude)
사용법: python tools/tgl/daily.py [--no-deploy] [--timeout 초] [--force] [--dry] [--dry-date YYYY-MM-DD]
시즌 규칙: 한 리그라도 시즌 중(off_season 아님)이면 매일 07:00, 둘 다 비시즌이면 일요일 22:00 실행분만 진행.
조기 종료: 비시즌이고 공식 유튜브 RSS 새 후보 0건 AND 어제·오늘 경기가 없으면 위임 생략(--force 제외). 시즌 중엔 데일리 종합 기사 때문에 매일 진행.
"""
import json
import re
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parents[2]          # projects/golf-monthly-2026
COMPANY = ROOT.parents[1]                            # D:/AI_Company
PY = sys.executable
KST = timezone(timedelta(hours=9))
NOW = datetime.now(KST)
DAY = NOW.strftime("%Y-%m-%d")
TGL = ROOT / "data" / "tgl"
RAW = ROOT / "raw" / "tgl"
RAW.mkdir(parents=True, exist_ok=True)
TASKS = COMPANY / "bridge" / "agent_tasks"
ALLOWED = ("data/tgl/", "assets/tgl/screenshots/")
ARGS = sys.argv[1:]
TIMEOUT = int(ARGS[ARGS.index("--timeout") + 1]) if "--timeout" in ARGS else 3600
RID = "02_1_deep_researcher"
LEAD_NOTE = "실행 안 함"


def olog(rid, status, msg):
    subprocess.run([PY, str(COMPANY / "bridge" / "office_log.py"), rid, status, msg], cwd=COMPANY)


def sh(*a, check=False):
    return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=check)


def finish(ok, stage, detail=""):
    rec = {"date": DAY, "finished_at": datetime.now(KST).isoformat(timespec="seconds"),
           "ok": ok, "stage": stage, "detail": detail[-2000:], "lead": LEAD_NOTE}
    (RAW / "last_run.json").write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8")
    olog("01_director", "DONE" if ok else "REJECTED",
         f"TGL 일일 갱신 {'완료' if ok else '실패'}: {stage}" + (f" — {detail[:80]}" if detail and not ok else ""))
    print(json.dumps(rec, ensure_ascii=False))
    sys.exit(0 if ok else 1)


def lead_step():
    """오늘의 핵심(첫 화면 상단 글, 대표 결정 2026-12-29). 실패해도 직전 글을 유지하고 계속 진행한다."""
    global LEAD_NOTE
    r = sh(PY, "tools/lead/daily.py")
    lines = [x for x in r.stdout.splitlines() if x.startswith("LEAD ")]
    LEAD_NOTE = lines[-1][5:] if lines else f"fail {(r.stderr or r.stdout)[-300:]}"
    return bool(sh("git", "status", "--porcelain", "--", "data/lead").stdout.strip())


def existing_video_ids():
    ids = set()
    for f in (TGL / "archive").glob("*.json"):
        for it in json.loads(f.read_text(encoding="utf-8"))["items"]:
            if it.get("video_id"):
                ids.add(it["video_id"])
    return ids


def rss_candidates():
    """허용 공식 채널의 RSS에서 최근 7일 TGL/WTGL 관련 새 영상 후보(사실 확인·요약은 Antigravity)."""
    src = json.loads((TGL / "sources.json").read_text(encoding="utf-8"))
    have, out = existing_video_ids(), []
    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015",
          "media": "http://search.yahoo.com/mrss/"}
    for ch in src.get("youtube_channels", []):
        cid = ch.get("channel_id")
        if not cid:
            continue
        try:
            xml = urllib.request.urlopen(f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}", timeout=20).read()
        except Exception as e:  # noqa: BLE001
            print(f"RSS 실패 {ch.get('name')}: {e}")
            continue
        for e in ET.fromstring(xml).findall("a:entry", ns):
            vid = e.findtext("yt:videoId", namespaces=ns)
            title = e.findtext("a:title", namespaces=ns) or ""
            pub = e.findtext("a:published", namespaces=ns) or ""
            if not vid or vid in have:
                continue
            if ch.get("name") != "TGL" and not re.search(r"\bW?TGL\b", title):
                continue
            try:
                if datetime.fromisoformat(pub) < NOW - timedelta(days=7):
                    continue
            except ValueError:
                pass
            out.append({"video_id": vid, "title": title, "published": pub, "channel": ch.get("name")})
    return out


def delegate(prompt, label):
    """bridge/agent_tasks에 작업을 쓰고 .done을 기다린다. 타임아웃이면 None."""
    tid = f"{datetime.now():%Y%m%d_%H%M%S_%f}_{RID}"
    task, result, done = (TASKS / f"{tid}.task.md", TASKS / f"{tid}.result.md", TASKS / f"{tid}.done")
    rel = lambda p: p.relative_to(COMPANY).as_posix()  # noqa: E731
    task.write_text(
        f"# 에이전트 작업 {tid}\n\n- 역할: 심층 리서처 — `roles/{RID}.md` 참고(출력 형식은 아래 지시 우선)\n"
        f"- 웹 검색: 필수 — 공식 사이트와 허용 매체를 실제로 확인\n"
        f"- 결과 저장: `{rel(result)}` (무엇을 추가·갱신했는지 10줄 이내 보고)\n"
        f"- 완료 신호: 결과 저장 후 `{rel(done)}` 생성\n\n## 지시\n\n{prompt}\n", encoding="utf-8")
    olog(RID, "WAITING", f"TGL {label} Antigravity 위임: {tid}")
    t0 = time.time()
    while not done.exists():
        if time.time() - t0 > TIMEOUT:
            done.write_text("cancelled: timeout", encoding="utf-8")
            olog(RID, "REJECTED", f"TGL {label}: Antigravity 응답 없음({TIMEOUT // 60}분)")
            return None
        time.sleep(5)
    olog(RID, "DONE", f"TGL {label} 결과 수신")
    return result.read_text(encoding="utf-8") if result.exists() else ""


def outside_changes():
    """허용 경로 밖 변경 목록(실행 전부터 있던 PRE 제외)."""
    bad = []
    for line in sh("git", "status", "--porcelain", "-uall").stdout.splitlines():
        p = line[3:].strip().strip('"')
        if not p.startswith(ALLOWED) and p not in globals().get("PRE", ()):
            bad.append(p)
    return bad


def rollback():
    sh("git", "checkout", "--", "data/tgl", "assets/tgl")
    sh("git", "clean", "-fdq", "--", "data/tgl", "assets/tgl")


def validate():
    r = sh(PY, "tools/tgl/validate.py")
    return r.returncode == 0, (r.stdout + r.stderr)[-3000:]


def has_match_yesterday_or_today(target_day_str):
    """data/tgl/schedule.json 기준 어제·오늘(KST) 경기가 있는지 확인한다.

    schedule.json 을 읽지 못하면 안전하게 True(위임 진행)를 돌려준다.
    """
    sched_path = TGL / "schedule.json"
    try:
        target = date.fromisoformat(target_day_str)
        window = {target - timedelta(days=1), target}
        sched = json.loads(sched_path.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        return True, [f"schedule.json 읽기 실패({type(exc).__name__}) — 안전상 위임"]

    hits = []
    for key in ("upcoming", "recent", "matches"):
        for item in sched.get(key, []) or []:
            if not isinstance(item, dict):
                continue
            raw_dt = item.get("start_iso") or item.get("date") or ""
            if not raw_dt:
                continue
            try:
                if "T" in raw_dt:
                    dt = datetime.fromisoformat(raw_dt.replace("Z", "+00:00"))
                    match_day = dt.astimezone(KST).date() if dt.tzinfo else dt.date()
                else:
                    match_day = date.fromisoformat(raw_dt[:10])
            except ValueError:
                continue
            if match_day in window:
                league = item.get("league", "")
                mid = item.get("match_id", "?")
                hits.append(f"{league}#{mid} ({match_day.isoformat()})")
    return bool(hits), hits


# ── 시즌 판단(대표 지시 2026-12-03): 한 리그라도 시즌 중이면 매일 아침, 둘 다 비시즌이면 일요일 밤에만 갱신
def in_season():
    try:
        st = json.loads((TGL / "status.json").read_text(encoding="utf-8"))["leagues"]
        return any(v.get("state") != "off_season" for v in st.values())
    except Exception:  # noqa: BLE001
        return True


if "--dry" in ARGS:
    check_day = ARGS[ARGS.index("--dry-date") + 1] if "--dry-date" in ARGS else DAY
    force_flag = "--force" in ARGS
    cands = [] if "--dry-no-rss" in ARGS else rss_candidates()
    has_match, match_hits = has_match_yesterday_or_today(check_day)
    early_exit = (not force_flag) and (len(cands) == 0) and (not has_match) and (not in_season())
    verdict = {
        "dry": True,
        "date": check_day,
        "in_season": in_season(),
        "force": force_flag,
        "rss_candidates": len(cands),
        "has_match_yesterday_or_today": has_match,
        "matches": match_hits,
        "early_exit": early_exit,
        "stage": "변동 없음(조기 종료)" if early_exit else "Antigravity 위임 진행",
    }
    print(json.dumps(verdict, ensure_ascii=False, indent=2))
    sys.exit(0)

if "--force" not in ARGS:
    season, evening = in_season(), NOW.hour >= 12
    if not evening and not season:
        print("비시즌: 아침 갱신 생략(일요일 밤 주간 갱신)")
        # 비시즌에도 새로 배포된 월호 기사가 있으면 첫 화면 글은 갱신한다
        if lead_step() and "--no-deploy" not in ARGS:
            r = sh(PY, "tools/deploy.py", f"Today's lead {DAY}", "--paths", "data/lead")
            finish(r.returncode == 0, "비시즌: 오늘의 핵심 배포", (r.stdout + r.stderr)[-300:])
        finish(True, "비시즌(TGL 갱신 생략)")
    if evening and (season or NOW.weekday() != 6):
        print("시즌 중이거나 일요일이 아님: 밤 갱신 생략"); sys.exit(0)

# ── 0. 시작 전 상태: 웹진 저장소에 다른 미커밋 변경이 있으면 섞이지 않게 중단
olog("01_director", "WORKING", f"[RUN_START] TGL·WTGL 일일 갱신 {DAY}")
PRE = set(outside_changes())  # 실행 전부터 있던 다른 작업 변경(사람·다른 작업)은 건드리지도, 배포하지도 않음
if sh("git", "status", "--porcelain", "--", "data/tgl", "assets/tgl").stdout.strip():
    finish(False, "사전 점검", "data/tgl·assets/tgl에 미커밋 변경 있음(이전 실행 잔여물?)")
if not PRE:
    sh("git", "pull", "-q", "--rebase")

# ── 1. 공식 사이트 캡처
olog("05_visual_designer", "WORKING", "TGL·WTGL 공식 사이트 캡처")
r = sh(PY, "tools/tgl/screenshot.py", "--update-status")
olog("05_visual_designer", "DONE" if r.returncode == 0 else "REJECTED",
     f"공식 사이트 캡처 {'완료' if r.returncode == 0 else '실패(계속 진행)'}")

# ── 2. 유튜브 후보
cands = rss_candidates()
(RAW / f"candidates_{DAY}.json").write_text(json.dumps(cands, ensure_ascii=False, indent=1), encoding="utf-8")
olog("02_research_lead", "DONE", f"공식 유튜브 새 영상 후보 {len(cands)}건")

# ── 2b. 변동 없는 날 조기 종료(대표 결정 2026-12-07): RSS 0건 & 어제·오늘 경기 없음 → 위임 생략
has_match, match_hits = has_match_yesterday_or_today(DAY)
if "--force" not in ARGS and len(cands) == 0 and not has_match and not in_season():  # 시즌 중엔 데일리 기사 때문에 매일 진행(12/10)
    if r.returncode != 0:
        # 캡처 실패로 생긴 잔여 파일(.latest_screenshots.json 등)을 되돌려 다음 날 사전 점검 실패를 방지
        rollback()
    elif sh("git", "status", "--porcelain", "--", "data/tgl", "assets/tgl").stdout.strip():
        if "--no-deploy" not in ARGS:
            ok_shot, _ = validate()
            if ok_shot:
                sh(PY, "tools/deploy.py", f"TGL/WTGL screenshot update {DAY}", "--paths", "data/tgl", "assets/tgl")
            else:
                rollback()
    finish(True, "변동 없음(조기 종료)", "공식 유튜브 RSS 새 후보 0건 · schedule.json 기준 어제·오늘 경기 없음")

# ── 3. Antigravity 위임
prompt = (ROOT / "tools" / "tgl" / "daily_prompt.md").read_text(encoding="utf-8")
prompt += (f"\n\n## 오늘 실행 정보\n- 실행 시각: {NOW.isoformat(timespec='minutes')} KST\n"
           f"- 공식 유튜브 RSS에서 찾은 새 영상 후보(중복 제외, 사실 확인 후 관련 있는 것만 추가): "
           f"`projects/golf-monthly-2026/raw/tgl/candidates_{DAY}.json` ({len(cands)}건)\n"
           f"- 공식 사이트 캡처는 이미 끝났고 `data/tgl/status.json`의 screenshots에 반영됨(그대로 둘 것).\n"
           f"- 직전 갱신 이후 빠진 기간이 있으면 그 기간의 경기·영상·기사도 함께 채운다.\n")
res = delegate(prompt, "일일 갱신")
if res is None:
    rollback()
    finish(False, "Antigravity 응답 없음")

# ── 3b. 원문 언론 기사 대표 이미지 주소 기록(이미지 3순위, 저장 안 함 — 대표 승인 2026-12-07)
sh(PY, "tools/tgl/fetch_og.py")
# 삭제·비공개된 기존 영상 목록 갱신(화면에서 숨김 → 스모크 404 방지)
sh(PY, "tools/tgl/check_videos.py")

# ── 4. 가드·검증(실패 시 1회 수정)
bad = outside_changes()
if bad:
    rollback()
    finish(False, "허용 경로 밖 수정 감지", ", ".join(bad[:5]))
ok, out = validate()
if not ok:
    fix = delegate("방금 갱신한 `projects/golf-monthly-2026/data/tgl/` 데이터가 검증에 실패했다. 아래 오류만 고쳐라. "
                   "기존 아카이브 항목은 수정·삭제 금지, `data/tgl/` 밖 수정 금지.\n\n```\n" + out + "\n```", "검증 오류 수정")
    ok, out = validate() if fix is not None else (False, out)
    if not ok or outside_changes():
        rollback()
        finish(False, "검증 실패", out)

# ── 4b. 오늘의 핵심
lead_step()

# ── 5. 배포
if not sh("git", "status", "--porcelain", "--", "data/tgl", "assets/tgl", "data/lead").stdout.strip():
    finish(True, "변경 없음")
if "--no-deploy" in ARGS:
    finish(True, "검증 통과(배포 생략)")
r = sh(PY, "tools/deploy.py", f"TGL/WTGL daily update {DAY}", "--paths", "data/tgl", "assets/tgl", "data/lead")
build = re.search(r"build (\d{8}-\d{4})", r.stdout)
if r.returncode != 0:
    finish(False, "배포 실패", r.stdout + r.stderr)
finish(True, f"배포 완료 build {build.group(1) if build else '?'}", r.stdout[-300:])
