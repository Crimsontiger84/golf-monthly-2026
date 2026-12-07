"""월호 일러스트 PNG를 WebP 두 크기(1600w `<id>.webp`, 800w `<id>-800.webp`)로 바꾸고 기사 데이터 경로를 고친다.
원본 PNG는 raw/png_backup/(git 제외)으로 옮긴다. 최적화 1단계(2026-12-07) 이후 새 월호 이미지용.
사용법: python tools/to_webp.py
"""
import json
import shutil
import sys
from pathlib import Path

from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parents[1]
IMG, BACKUP = ROOT / "assets" / "img", ROOT / "raw" / "png_backup"
done = []
for png in sorted(IMG.glob("*/*.png")):
    im = Image.open(png).convert("RGB")
    for w, q, suffix in ((1600, 84, ""), (800, 82, "-800")):
        out = im if im.width <= w else im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        out.save(png.with_name(png.stem + suffix + ".webp"), "WEBP", quality=q, method=6)
    dest = BACKUP / png.parent.name / png.name
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(png), str(dest))
    done.append(png.relative_to(ROOT).as_posix())
if done:
    for f in (ROOT / "data" / "2026").glob("*.json"):
        s = f.read_text(encoding="utf-8")
        t = s
        for p in done:
            t = t.replace(p, p[:-4] + ".webp")
        if t != s:
            f.write_text(t, encoding="utf-8")
print(f"WebP 변환 {len(done)}장")
