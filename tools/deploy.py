"""배포: 데이터 검증 → 빌드 번호 도장(캐시 무효화) → 커밋·푸시 → GitHub Pages 배포 완료 대기 → 실제 사이트 확인.
사용법: python tools/deploy.py "커밋 메시지"
"""
import re
import subprocess
import sys
import time
import urllib.request
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GH = r"C:\Program Files\GitHub CLI\gh.exe"
REPO = "Crimsontiger84/golf-monthly-2026"
SITE = "https://crimsontiger84.github.io/golf-monthly-2026/"
sys.stdout.reconfigure(encoding="utf-8")


def run(*a, check=True):
    return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=check).stdout.strip()


if subprocess.run([sys.executable, "tools/validate.py"], cwd=ROOT).returncode:
    sys.exit("검증 실패 — 배포 중단")
if subprocess.run([sys.executable, "tools/tgl/validate.py"], cwd=ROOT).returncode:
    sys.exit("TGL 데이터 검증 실패 — 배포 중단")
if subprocess.run([sys.executable, "tools/lead/validate.py"], cwd=ROOT).returncode:
    sys.exit("오늘의 핵심 검증 실패 — 배포 중단")
if subprocess.run([sys.executable, "tools/generate_articles.py"], cwd=ROOT).returncode:
    sys.exit("기사 정적 페이지 생성 실패 — 배포 중단")
if subprocess.run([sys.executable, "tools/generate_feeds.py"], cwd=ROOT).returncode:
    sys.exit("sitemap/RSS 생성 실패 — 배포 중단")

build = datetime.now().strftime("%Y%m%d-%H%M")
idx = ROOT / "index.html"
html = idx.read_text(encoding="utf-8")
html = re.sub(r'(<meta name="build" content=")[^"]*(")', rf"\g<1>{build}\2", html)
html = re.sub(r"\?v=[A-Za-z0-9-]+", f"?v={build}", html)
idx.write_text(html, encoding="utf-8")

sw = ROOT / "sw.js"
if sw.is_file():
    sw_txt = re.sub(r"(const BUILD = ')[^']*(';)", rf"\g<1>{build}\2", sw.read_text(encoding="utf-8"))
    sw.write_text(sw_txt, encoding="utf-8")

if subprocess.run([sys.executable, "tools/smoke.py"], cwd=ROOT).returncode:
    sys.exit("스모크 테스트 실패 — 배포 중단")

# --paths a b ...: 지정 경로(+index.html·sw.js 빌드 도장 + sitemap/rss + 정적 기사)만 커밋 (일일 자동 갱신용)
if "--paths" in sys.argv:
    run("git", "add", "index.html", "sw.js", "sitemap.xml", "rss.xml", "a", *sys.argv[sys.argv.index("--paths") + 1:])
else:
    run("git", "add", "-A")
msg = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] != "--paths" else f"Deploy {build}"
run("git", "commit", "-m", f"{msg}\n\nBuild {build}\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>", check=False)
run("git", "push", "-q")
head = run("git", "rev-parse", "--short=7", "HEAD")

for _ in range(40):
    st = run(GH, "api", f"repos/{REPO}/pages/builds/latest", "--jq", '.status + " " + .commit[0:7]', check=False)
    if st == f"built {head}":
        break
    time.sleep(5)
live = urllib.request.urlopen(f"{SITE}index.html?check={build}", timeout=20).read().decode("utf-8", "ignore")
ok = build in live
print(f"커밋 {head} · Pages {st} · 실제 사이트 build {build} {'반영됨' if ok else '아직 미반영(CDN 지연)'}")
