"""Subset the local Noto SC variable fonts to just the glyphs used by this site.

The project keeps all runtime files local (no Google Fonts / CDN requests).
Run with the system Python after installing fonttools + brotli into gongj/pydeps:
    PYTHONPATH=gongj/pydeps python gongj/build-fonts.py
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCAL_DEPS = ROOT / "gongj" / "pydeps"
if LOCAL_DEPS.exists():
    sys.path.insert(0, str(LOCAL_DEPS))

from fontTools import subset
from fontTools.ttLib import TTFont


FONT_JOBS = [
    (Path(r"C:\Windows\Fonts\NotoSerifSC-VF.ttf"), ROOT / "assets" / "fonts" / "serif-sc.woff2"),
    (Path(r"C:\Windows\Fonts\NotoSansSC-VF.ttf"), ROOT / "assets" / "fonts" / "sans-sc.woff2"),
]

TEXT_SOURCES = [
    ROOT / "index.html",
    ROOT / "styles.css",
    ROOT / "app.js",
    ROOT / "assets" / "scenes.json",
]

# Characters that arrive through dynamic values or are handy in UI fallbacks.
EXTRA = (
    " 0123456789"
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    ".,:;!?+-_/\\|()[]{}<>@#%&*='\"`~$^"
    "，。！？、；：（）【】《》〈〉「」『』“”‘’—…·～"
    "°′″×÷→←↑↓↗↘↖↙✓✕"
)


def collect_characters() -> str:
    characters = set(EXTRA)
    for path in TEXT_SOURCES:
        characters.update(path.read_text(encoding="utf-8"))
    # Drop control characters and characters outside the font's expected range.
    return "".join(sorted(ch for ch in characters if ord(ch) >= 32))


def build_font(source: Path, target: Path, characters: str) -> None:
    if not source.exists():
        raise FileNotFoundError(f"Source font not found: {source}")
    target.parent.mkdir(parents=True, exist_ok=True)

    options = subset.Options()
    options.flavor = "woff2"
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.name_legacy = True
    options.recalc_bounds = True
    options.recalc_timestamp = False
    options.notdef_outline = True

    font = TTFont(source)
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text=characters)
    subsetter.subset(font)
    font.flavor = "woff2"
    font.save(target)
    print(f"[fonts] {source.name} -> {target.relative_to(ROOT)} ({target.stat().st_size / 1024:.1f} KB, {len(characters)} glyph candidates)")


def main() -> None:
    characters = collect_characters()
    for source, target in FONT_JOBS:
        build_font(source, target, characters)


if __name__ == "__main__":
    main()
