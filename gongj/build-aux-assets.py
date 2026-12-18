"""Generate small local-only decorative assets: grain tile + favicon.

Usage: python gongj/build-aux-assets.py
"""

from __future__ import annotations

import random
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"


def build_noise() -> None:
    size = 180
    rng = np.random.default_rng(20260917)
    base = 128.0
    grain = rng.normal(0.0, 28.0, (size, size))
    # a little low-frequency mottling so the grain feels like film, not static
    coarse = rng.normal(0.0, 1.0, (size // 6, size // 6))
    coarse = np.kron(coarse, np.ones((6, 6)))[:size, :size]
    field = np.clip(base + grain + coarse * 8.0, 0, 255).astype(np.uint8)
    rgba = np.dstack([field, field, field, np.full_like(field, 255)])
    image = Image.fromarray(rgba, mode="RGBA")
    dest = ASSETS / "noise.png"
    image.save(dest, optimize=True)
    print(f"[aux] noise -> {dest.relative_to(ROOT)} ({dest.stat().st_size / 1024:.1f} KB)")


def build_favicon() -> None:
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#16372d"/>
      <stop offset="1" stop-color="#06140f"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f3d8a6"/>
      <stop offset="1" stop-color="#c39452"/>
    </linearGradient>
  </defs>
  <circle cx="32" cy="32" r="31" fill="url(#bg)"/>
  <circle cx="32" cy="32" r="28.2" fill="none" stroke="url(#gold)" stroke-width="1.2" opacity=".8"/>
  <path d="M15.5 39.2c4.2-10.2 10-15.2 16.5-15.2s12.3 5 16.5 15.2" fill="none" stroke="url(#gold)" stroke-width="2" stroke-linecap="round"/>
  <path d="M12.5 43.5h39" fill="none" stroke="url(#gold)" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M17 48.4c4.2-2.1 8.4-2.1 13 0s8.8 2.1 13 0" fill="none" stroke="url(#gold)" stroke-width="1.4" stroke-linecap="round" opacity=".9"/>
  <path d="M32 20.8v4.4" stroke="#f0d3a1" stroke-width="1.5" stroke-linecap="round"/>
  <circle cx="32" cy="18.3" r="2" fill="#f0d3a1"/>
</svg>
"""
    dest = ASSETS / "favicon.svg"
    dest.write_text(svg, encoding="utf-8")
    print(f"[aux] favicon -> {dest.relative_to(ROOT)}")


if __name__ == "__main__":
    build_noise()
    build_favicon()
