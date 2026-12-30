#!/usr/bin/env python3
"""고기 사진 표시용 WebP 파생본 생성 (원본 JPEG 보존).

public/photos/*.jpg (1920px, 250~860KB)는 Wikimedia Commons 원본이라 그대로 두고,
화면이 실제로 쓰는 크기별 WebP 파생본을 옆에 만든다. `src/components/Photo.jsx` 가
용도에 맞는 파생본을 고르고, WebP 를 못 쓰는 브라우저에서만 원본 JPEG 로 되돌아간다.

  <stem>-thumb.webp   긴 변 200px  — 38~54px 목록 썸네일 (rank-row·wish-row·recent-row)
  <stem>-800.webp     긴 변 800px  — 카드(16:9, 390px 폭 2x 화면까지) srcset 800w
  <stem>-1200.webp    긴 변 1200px — 카드 고배율·상세 모달 srcset 1200w

사용
    python3 scripts/build-photo-webp.py            # 없는 파생본만 생성
    python3 scripts/build-photo-webp.py --force    # 전부 다시 생성
    python3 scripts/build-photo-webp.py --check    # 누락·오래된 파생본만 확인 (종료코드 1)
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PHOTOS = ROOT / "public" / "photos"

# (접미사, 긴 변 px, 품질)
VARIANTS = [
    ("thumb", 200, 80),
    ("800", 800, 80),
    ("1200", 1200, 80),
]


def output_path(src: Path, suffix: str) -> Path:
    return src.with_name(f"{src.stem}-{suffix}.webp")


def is_fresh(src: Path, out: Path) -> bool:
    return out.exists() and out.stat().st_mtime >= src.stat().st_mtime


def main() -> int:
    force = "--force" in sys.argv
    check = "--check" in sys.argv
    sources = sorted(PHOTOS.glob("*.jpg"))
    made = skipped = 0
    stale: list[str] = []
    for src in sources:
        with Image.open(src) as im:
            rgb = im.convert("RGB")
            long_edge = max(rgb.size)
            for suffix, edge, quality in VARIANTS:
                out = output_path(src, suffix)
                if not force and is_fresh(src, out):
                    skipped += 1
                    continue
                stale.append(out.name)
                if check:
                    continue
                scale = min(1.0, edge / long_edge)
                size = (max(1, round(rgb.width * scale)), max(1, round(rgb.height * scale)))
                resized = rgb if scale >= 1.0 else rgb.resize(size, Image.LANCZOS)
                resized.save(out, "WEBP", quality=quality, method=6)
                made += 1
    verb = "확인" if check else "생성"
    print(f"사진 WebP 파생본 {verb}: 원본 {len(sources)}장 · 새로 {made if not check else len(stale)} · 유지 {skipped}")
    if check:
        return 1 if stale else 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
