"""페어웨이 2026 데이터 검증기. 사용법: python tools/validate.py [--urls] [--no-cache]
--urls: 출처 URL 접속 확인(로컬 캐시 7일 2xx/3xx, 24시간 403/429 쿨다운)
--no-cache: 캐시를 무시하고 모든 URL을 새로 확인
"""
from concurrent.futures import ThreadPoolExecutor
import json
import re
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS_DIR = ROOT / "tools"
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))
from url_cache import UrlCache  # noqa: E402

DATA = ROOT / "data"
CACHE_PATH = ROOT / "raw" / "url_cache.json"
TOURS = {"PGA", "LPGA", "KPGA", "KLPGA"}
CATS = {"equipment", "media", "sponsorship", "screen_tech", "course_travel", "policy"}
errors, warns = [], []
try:
    sys.stdout.reconfigure(encoding="utf-8")
except AttributeError:
    pass


def err(where, msg):
    errors.append(f"[ERR] {where}: {msg}")


def warn(where, msg):
    warns.append(f"[WARN] {where}: {msg}")


def i18n(where, v, required=True):
    if not isinstance(v, dict) or not all(isinstance(v.get(k), str) for k in ("ko", "en")):
        err(where, "ko/en 문자열 객체가 아님")
    elif required and not (v["ko"].strip() and v["en"].strip()):
        err(where, "ko 또는 en이 비어 있음")


def d(where, s):
    try:
        return date.fromisoformat(s)
    except (TypeError, ValueError):
        err(where, f"날짜 형식 오류: {s!r}")


def money(where, v):
    if v is None:
        return
    if not (isinstance(v, dict) and isinstance(v.get("amount"), (int, float)) and re.fullmatch(r"[A-Z]{3}", str(v.get("currency")))):
        err(where, "금액은 {amount: 숫자, currency: 'USD'|'KRW'} 또는 null")


players = json.loads((DATA / "players.json").read_text(encoding="utf-8"))
pids = set()
for i, p in enumerate(players):
    w = f"players[{i}]"
    if p.get("id") in pids:
        err(w, f"중복 id {p.get('id')}")
    pids.add(p.get("id"))
    i18n(w + ".name", p.get("name"))
    if not re.fullmatch(r"[A-Z]{3}", str(p.get("country"))):
        err(w, "country는 ISO alpha-3")
    if not set(p.get("tours", [])) <= TOURS:
        err(w, "알 수 없는 투어")

used_players, event_ids, urls = set(), set(), []
index = json.loads((DATA / "index.json").read_text(encoding="utf-8"))
for m in index["months"]:
    f = DATA / str(index["year"]) / f"{m['month']:02d}.json"
    if m["status"] == "planned":
        continue
    if not f.exists():
        err(str(f), "index에 있으나 파일 없음")
        continue
    mo = json.loads(f.read_text(encoding="utf-8"))
    w = f.name
    i18n(w + ".summary", mo.get("summary"))
    cov = mo.get("cover") or {}
    evs = mo.get("events", [])
    ids_here = {e.get("id") for e in evs}
    if not cov and not evs and m["status"] == "in_progress":
        # 오프시즌 진행 중 달(정규 대회 0건): 커버 대회가 없을 수 있다(12월호 중간판, 2026-12-10)
        warn(w, "정규 대회 0건·cover 없음(진행 중 오프시즌 달)")
    else:
        i18n(w + ".cover.story", cov.get("story"))
        if cov.get("event_id") not in ids_here:
            err(w, "cover.event_id가 이 달 대회에 없음")
    for e in evs:
        we = f"{w}:{e.get('id')}"
        if e.get("id") in event_ids:
            err(we, "중복 대회 id")
        event_ids.add(e.get("id"))
        if e.get("tour") not in TOURS:
            err(we, f"tour 오류 {e.get('tour')}")
        for k in ("name", "venue", "location"):
            i18n(f"{we}.{k}", e.get(k))
        s, en = d(we, e.get("start")), d(we, e.get("end"))
        if s and en:
            if s > en:
                err(we, "start > end")
            if (en.year, en.month) != (mo["year"], mo["month"]):
                err(we, "최종 라운드(end)가 이 달이 아님")
        if e.get("winner_id") not in pids:
            err(we, f"winner_id {e.get('winner_id')} 가 players.json에 없음")
        used_players.add(e.get("winner_id"))
        for cid in e.get("co_winner_ids", []):
            if cid not in pids:
                err(we, f"co_winner_id {cid} 가 players.json에 없음")
            used_players.add(cid)
        if not re.fullmatch(r"[-+]?\d+ \(\d+\)|E \(\d+\)", str(e.get("score"))):
            warn(we, f"score 형식 확인: {e.get('score')}")
        money(we + ".purse", e.get("purse"))
        money(we + ".winner_prize", e.get("winner_prize"))
        if not e.get("sources"):
            err(we, "출처 없음")
        urls += e.get("sources", [])
        if e.get("verified") is not True:
            warn(we, "verified=false → 사이트에 노출되지 않음")
    if not 3 <= len(mo.get("issues", [])) <= 5:
        warn(w, f"산업 이슈 {len(mo.get('issues', []))}개 (권장 3~5)")
    for it in mo.get("issues", []):
        wi = f"{w}:{it.get('id')}"
        if it.get("category") not in CATS:
            err(wi, f"category 오류 {it.get('category')}")
        i18n(wi + ".title", it.get("title"))
        i18n(wi + ".summary", it.get("summary"))
        d(wi, it.get("date"))
        if not it.get("sources"):
            err(wi, "출처 없음")
        urls += it.get("sources", [])

    # ---- 기사 (MM.articles.json)
    af = f.with_name(f"{m['month']:02d}.articles.json")
    if not af.exists():
        warn(af.name, "기사 파일 없음")
        continue
    arts = json.loads(af.read_text(encoding="utf-8")).get("articles", [])
    MINLEN = {"editor": 200, "cover": 1500, "tour": 800, "industry": 600, "player": 700, "numbers": 100}
    evmap = {e["id"]: e for e in evs}
    pname = {p["id"]: p for p in players}
    seen = set()
    for a in arts:
        wa = f"{af.name}:{a.get('id')}"
        if a.get("id") in seen:
            err(wa, "중복 기사 id")
        seen.add(a.get("id"))
        sec = a.get("section")
        if sec not in MINLEN:
            err(wa, f"section 오류 {sec}")
        for k in ("title", "dek", "byline", "body"):
            i18n(f"{wa}.{k}", a.get(k))
        body = (a.get("body") or {}).get("ko", "")
        if sec in MINLEN and len(body) < MINLEN[sec]:
            warn(wa, f"한국어 본문 {len(body)}자 (권장 {MINLEN[sec]}자 이상)")
        if len((a.get("body") or {}).get("en", "")) < len(body) * 0.8:
            warn(wa, "영어 본문이 한국어보다 많이 짧음")
        d(wa, a.get("date"))
        if not str((a.get("hero") or {}).get("src", "")).startswith("assets/img/"):
            err(wa, "hero.src 경로 오류")
        for eid in a.get("event_ids", []):
            if eid not in evmap:
                err(wa, f"event_id {eid} 없음")
            else:
                win = pname.get(evmap[eid]["winner_id"], {}).get("name", {}).get("ko", "")
                if sec == "tour" and win and win.split()[-1] not in body and win not in body:
                    warn(wa, f"본문에 우승자 '{win}' 언급 없음")
        for pid in a.get("player_ids", []):
            if pid not in pids:
                err(wa, f"player_id {pid} 없음")
        srcs = a.get("sources", [])
        if len(srcs) < 2:
            err(wa, f"출처 {len(srcs)}개 (2개 이상 필요)")
        for s in srcs:
            if not (s.get("outlet") and s.get("url", "").startswith("http")):
                err(wa, f"출처 형식 오류 {s}")
            if "image" in s and not str(s["image"]).startswith("https://"):
                err(wa, f"출처 image는 https 외부 주소여야 함: {s['image']}")
            urls.append(s.get("url", ""))
        for c in a.get("charts", []):
            if any(len(s.get("values", [])) != len(c.get("labels", [])) for s in c.get("series", [])):
                err(wa, "차트 값 개수와 라벨 개수 불일치")
    print(f"{af.name}: 기사 {len(arts)}편, 한국어 본문 총 {sum(len(a['body']['ko']) for a in arts if a.get('body'))}자")

for p in pids - used_players:
    warn("players.json", f"{p}: 우승 기록 없는 선수")

def load_prev_monthly_urls():
    """HEAD 커밋의 data/2026/*.json 에서 기존 출처 URL 집합을 수집한다(신규·변경 URL 감지용)."""
    prev = set()
    try:
        res = subprocess.run(
            ["git", "ls-tree", "-r", "--name-only", "HEAD", "data/2026"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode != 0:
            return prev
        for rel in [ln.strip() for ln in res.stdout.splitlines() if ln.strip().endswith(".json")]:
            show = subprocess.run(
                ["git", "show", f"HEAD:{rel}"],
                cwd=ROOT,
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=False,
            )
            if show.returncode != 0:
                continue
            doc = json.loads(show.stdout)
            for ev in doc.get("events", []):
                prev.update(u for u in ev.get("sources", []) if isinstance(u, str))
            for it in doc.get("issues", []):
                prev.update(u for u in it.get("sources", []) if isinstance(u, str))
            for art in doc.get("articles", []):
                for s in art.get("sources", []):
                    if isinstance(s, dict) and isinstance(s.get("url"), str):
                        prev.add(s["url"])
    except Exception:
        return set()
    return prev


if "--urls" in sys.argv:
    no_cache = "--no-cache" in sys.argv
    cache = UrlCache(CACHE_PATH, enabled=not no_cache)
    prev_urls = load_prev_monthly_urls()
    unique_urls = sorted(u for u in set(urls) if u)
    stats = {"live": 0, "cached_2xx": 0, "cooldown_403": 0}

    def check_one_url(u):
        is_new = bool(prev_urls) and (u not in prev_urls)
        if not no_cache and not is_new:
            hit = cache.get(u, allow_ok=True, allow_cooldown=True)
            if hit is not None:
                if hit["kind"] == "ok":
                    return "cached_2xx", None
                return "cooldown_403", f"접속 실패 {u} (HTTP Error {hit['status']} [24h cooldown])"
        try:
            req = urllib.request.Request(u, method="GET", headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=15) as resp:
                code = resp.status
                final_u = resp.geturl()
            if code < 400:
                cache.record(u, code, final_u)
                return "live", None
            if code in (403, 429):
                cache.record(u, code, final_u)
            else:
                cache.record(u, None)
            return "live", f"{code} {u}"
        except urllib.error.HTTPError as ex:
            if ex.code in (403, 429):
                cache.record(u, ex.code, ex.geturl() or u)
            else:
                cache.record(u, None)
            return "live", f"접속 실패 {u} ({str(ex)[:60]})"
        except Exception as ex:
            cache.record(u, None)
            return "live", f"접속 실패 {u} ({str(ex)[:60]})"

    with ThreadPoolExecutor(max_workers=8) as pool:
        for kind, msg in pool.map(check_one_url, unique_urls):
            stats[kind] += 1
            if msg:
                warn("url", msg)
    cache.save()
    print(
        f"URL 점검: 총 {len(unique_urls)}건 "
        f"(실제 요청 {stats['live']}건, 2xx 캐시 {stats['cached_2xx']}건, 403/429 쿨다운 {stats['cooldown_403']}건)"
    )

print("\n".join(errors + warns) or "문제 없음")
print(f"\n결과: 오류 {len(errors)}건, 경고 {len(warns)}건, 대회 {len(event_ids)}개, 선수 {len(pids)}명")
sys.exit(1 if errors else 0)
