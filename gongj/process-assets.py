#!/usr/bin/env python3
"""Build the panorama assets for 云上六职.

The source is the seven-scene 720yun tour “2026年入秋的六安职业技术学院”.
Each source scene is delivered as six 2500 x 2500 cube faces.  This script:

  1. stitches the cube faces into a full equirectangular panorama
     (with the same orientation convention Three.js uses);
  2. applies a restrained, consistent colour grade and light sharpening;
  3. exports desktop (6144x3072) and mobile (4096x2048) masters;
  4. renders scene previews / cards from the curated opening view;
  5. writes assets/scenes.json with copy, credits and link hotspots.

Usage (from the project root):
    python gongj/process-assets.py
    python gongj/process-assets.py --only south-gate
    python gongj/process-assets.py --previews-only

Dependencies: Pillow + numpy (system Python is fine).
"""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / ".tmp" / "yun-raw"
SOURCE_JSON = ROOT / ".tmp" / "probe" / "yun-scene-data.json"
OUT_DIR = ROOT / "assets"
PANO_DIR = OUT_DIR / "panos"

# Curated route: start at the south gate, then move through campus and finish at
# the west gate.  `h` and `v` are krpano/source viewing angles in degrees; the
# app maps them to Three.js with camera.rotation.set(v, -h, 0, 'YXZ').
SCENES = [
    {
        "slug": "south-gate",
        "sourceId": "33188417",
        "title": "南大门",
        "short": "南门",
        "place": "南门广场 · 荷花池",
        "en": "SOUTH GATE · LOTUS POND",
        "desc": "从南大门启程，一池荷风把喧闹留在身后。沿正阳路向北望去，教学区、生活区与圆梦湖在浓荫深处依次铺开——这是六职给每位来客的第一眼。",
        "tags": ["南门广场", "荷花池", "香樟林"],
        "h": -112.0,
        "v": -4.0,
        "fov": 68.0,
    },
    {
        "slug": "zhixing",
        "sourceId": "33188412",
        "title": "知行楼",
        "short": "知行楼",
        "place": "知行楼 · 湖畔教学区",
        "en": "ZHIXING BUILDING · LAKESIDE",
        "desc": "穿过林荫大道，知行楼在圆梦湖畔展开。灰白立面与一条明快的红相互映衬，楼前广场、湖岸步道与远处教学楼群，拼出校园最有秩序感的一幅画面。",
        "tags": ["知行楼", "圆梦湖", "中心广场"],
        "h": -116.0,
        "v": -8.0,
        "fov": 74.0,
    },
    {
        "slug": "qingtong",
        "sourceId": "33188421",
        "title": "青桐园",
        "short": "青桐园",
        "place": "女生公寓 · 生活区",
        "en": "QINGTONG GARDEN · RESIDENCES",
        "desc": "一排排宿舍楼在香樟与梧桐的掩映下铺开，蓝色球场是这片生活区最鲜亮的底色。晨光、树影与年轻的身影，构成六职最日常也最动人的风景。",
        "tags": ["青桐园", "女生公寓", "篮球场"],
        "h": 10.0,
        "v": -9.0,
        "fov": 68.0,
    },
    {
        "slug": "zhiqin",
        "sourceId": "33188415",
        "title": "志勤楼",
        "short": "志勤楼",
        "place": "志勤楼 · 香樟园",
        "en": "ZHIQIN BUILDING · CAMPUS LIFE",
        "desc": "志勤楼旁，香樟园、南苑食堂与成排的男生公寓相依。午后的楼影洒在广场与湖岸，这里是校园烟火气最浓的一隅。",
        "tags": ["志勤楼", "香樟园", "南苑食堂"],
        "h": -45.0,
        "v": -14.0,
        "fov": 70.0,
    },
    {
        "slug": "track",
        "sourceId": "33188416",
        "title": "田径场",
        "short": "田径场",
        "place": "田径场 · 运动区",
        "en": "ATHLETIC FIELD · TRACK & FIELD",
        "desc": "红与绿在航拍镜头里格外鲜明。标准跑道环抱茵茵草坪，四周的球场与看台像一圈跳动的音符，记录着每一次起跑、冲刺与喝彩。",
        "tags": ["田径场", "足球场", "看台"],
        "h": -52.0,
        "v": -16.0,
        "fov": 72.0,
    },
    {
        "slug": "lake",
        "sourceId": "33188419",
        "title": "圆梦湖",
        "short": "圆梦湖",
        "place": "圆梦湖 · 湖心栈桥",
        "en": "YUANMENG LAKE · WATERFRONT",
        "desc": "圆梦湖像一面落在校园里的镜子，倒映着知行楼的轮廓与流云。木栈桥探入湖心，岸边垂柳与书声相伴，是六职人最爱的散步路线。",
        "tags": ["圆梦湖", "木栈桥", "湖岸步道"],
        "h": -82.0,
        "v": -20.0,
        "fov": 72.0,
    },
    {
        "slug": "west-gate",
        "sourceId": "33188420",
        "title": "西门",
        "short": "西门",
        "place": "西门 · 入校石桥",
        "en": "WEST GATE · BRIDGE & AVENUE",
        "desc": "西门外的烟火气，与门内的林荫书声只隔一座石桥。桥下河水缓缓流过，笔直的入校大道穿过香樟林，把来客一路引向圆梦湖畔。",
        "tags": ["西大门", "入校石桥", "林荫大道"],
        "h": 0.0,
        "v": -22.0,
        "fov": 72.0,
    },
]

BY_SOURCE = {s["sourceId"]: s for s in SCENES}
BY_SLUG = {s["slug"]: s for s in SCENES}

# Gentle global look: a touch more contrast and colour, no heavy HDR look.
DEFAULT_GRADE = {
    "contrast": 1.05,
    "color": 1.06,
    "brightness": 1.015,
    "sharp_radius": 0.8,
    "sharp_percent": 42,
    "quality_high": 88,
    "quality_mid": 85,
    "quality_preview": 83,
    "quality_thumb": 83,
}

# Slight per-scene adjustments keep the series feeling like one set.
SCENE_GRADE = {
    "track": {"color": 1.02, "contrast": 1.04},
    "south-gate": {"color": 1.06, "brightness": 1.02},
    "west-gate": {"color": 1.05},
}


def log(message: str) -> None:
    print(f"[assets] {message}", flush=True)


def load_faces(source_id: str):
    folder = RAW_DIR / source_id
    faces = {}
    for key in "fblrdu":
        path = folder / f"mobile_{key}.jpg"
        if not path.exists():
            raise FileNotFoundError(f"Missing cube face: {path}")
        faces[key] = np.asarray(Image.open(path).convert("RGB"), dtype=np.float32)
    sizes = {f.shape[:2] for f in faces.values()}
    if sizes != {(2500, 2500)}:
        raise ValueError(f"Unexpected face sizes for {source_id}: {sizes}")
    return faces


def stitch_equirect(faces, width: int, height: int, strip: int = 160) -> Image.Image:
    """Project six cube faces into a Three.js-compatible equirectangular image.

    Equirect world direction for pixel (u, v), top row = up:
        a = 2*pi*(u - 0.5);  lat = pi*(0.5 - v)
        world = (cos(lat)*cos(a), sin(lat), cos(lat)*sin(a))
    The source panorama's local direction is (sx, sy, sz) = (world.x, world.y, -world.z).
    Face UVs below are for the 720yun source cube faces (f, b, l, r, u, d).
    """
    out = np.zeros((height, width, 3), dtype=np.uint8)
    cols = (np.arange(width, dtype=np.float32) + 0.5) / width
    a = 2 * math.pi * (cols - 0.5)
    ca = np.cos(a)[None, :]
    sa = np.sin(a)[None, :]
    side = faces["f"].shape[0]
    e = 1e-6

    for j0 in range(0, height, strip):
        j1 = min(j0 + strip, height)
        rows = j1 - j0
        lat = math.pi * (0.5 - (np.arange(j0, j1, dtype=np.float32) + 0.5) / height)
        cl = np.cos(lat)[:, None]

        # World-space ray → source-local ray.
        sx = cl * ca
        sz = -(cl * sa)
        sy = np.broadcast_to(np.sin(lat)[:, None], (rows, width))
        ax, ay, az = np.abs(sx), np.abs(sy), np.abs(sz)

        block = np.zeros((rows, width, 3), dtype=np.float32)
        filled = np.zeros((rows, width), dtype=bool)
        specs = [
            ("f", (sz >= ax) & (sz >= ay), (sx / (sz + e) + 1) * 0.5, (1 - sy / (sz + e)) * 0.5),
            ("b", (sz <= -ax) & (sz <= -ay), (sx / (sz - e) + 1) * 0.5, (1 - sy / np.maximum(-sz, e)) * 0.5),
            ("r", (sx >= ay) & (sx >= az), (1 - sz / (sx + e)) * 0.5, (1 - sy / (sx + e)) * 0.5),
            ("l", (sx <= -ay) & (sx <= -az), (sz / np.maximum(-sx, e) + 1) * 0.5, (1 - sy / np.maximum(-sx, e)) * 0.5),
            ("u", (sy >= ax) & (sy >= az), (sx / (sy + e) + 1) * 0.5, (sz / (sy + e) + 1) * 0.5),
            ("d", (sy <= -ax) & (sy <= -az), (sx / np.maximum(-sy, e) + 1) * 0.5, (1 - sz / np.maximum(-sy, e)) * 0.5),
        ]

        for key, mask, uu, vv in specs:
            mask = mask & ~filled
            if not mask.any():
                continue
            u = np.clip(uu[mask], 0.0, 1.0) * (side - 1)
            v = np.clip(vv[mask], 0.0, 1.0) * (side - 1)
            x0 = np.floor(u).astype(np.int32)
            y0 = np.floor(v).astype(np.int32)
            x1 = np.minimum(x0 + 1, side - 1)
            y1 = np.minimum(y0 + 1, side - 1)
            fx = (u - x0)[:, None]
            fy = (v - y0)[:, None]
            arr = faces[key]
            block[mask] = (
                arr[y0, x0] * (1 - fx) * (1 - fy)
                + arr[y0, x1] * fx * (1 - fy)
                + arr[y1, x0] * (1 - fx) * fy
                + arr[y1, x1] * fx * fy
            )
            filled[mask] = True

        if not filled.all():
            raise RuntimeError("Cube projection left uncovered pixels")
        out[j0:j1] = np.clip(block, 0, 255).astype(np.uint8)

    return Image.fromarray(out, "RGB")


def grade_panorama(img: Image.Image, slug: str) -> Image.Image:
    params = {**DEFAULT_GRADE, **SCENE_GRADE.get(slug, {})}
    img = ImageEnhance.Contrast(img).enhance(params["contrast"])
    img = ImageEnhance.Color(img).enhance(params["color"])
    img = ImageEnhance.Brightness(img).enhance(params["brightness"])
    if params["sharp_percent"]:
        img = img.filter(
            ImageFilter.UnsharpMask(
                radius=params["sharp_radius"],
                percent=params["sharp_percent"],
                threshold=2,
            )
        )
    return img


def render_view(
    equirect: np.ndarray,
    h_deg: float,
    v_deg: float,
    vfov_deg: float,
    out_w: int,
    out_h: int,
) -> Image.Image:
    """Perspective view from an equirect array using the app's camera model."""
    eh, ew, _ = equirect.shape
    xs = np.linspace(-1.0, 1.0, out_w, dtype=np.float32)[None, :]
    ys = np.linspace(1.0, -1.0, out_h, dtype=np.float32)[:, None]
    h = math.radians(h_deg)
    v = math.radians(v_deg)
    t = math.tan(math.radians(vfov_deg) * 0.5)
    aspect = out_w / out_h

    # Source-local basis: forward, screen-right, screen-up.
    fx, fy, fz = math.sin(h) * math.cos(v), math.sin(v), math.cos(h) * math.cos(v)
    rx, ry, rz = math.cos(h), 0.0, -math.sin(h)
    ux, uy, uz = -math.sin(h) * math.sin(v), math.cos(v), -math.cos(h) * math.sin(v)

    dx = fx + xs * t * rx + ys * (t / aspect) * ux
    dy = fy + xs * t * ry + ys * (t / aspect) * uy
    dz = fz + xs * t * rz + ys * (t / aspect) * uz
    # World-space direction for sampling our equirect (world.z = -source.z).
    wx = dx
    wy = dy
    wz = -dz
    length = np.sqrt(wx * wx + wy * wy + wz * wz)
    wx, wy, wz = wx / length, wy / length, wz / length

    uu = (np.arctan2(wz, wx) / (2 * math.pi) + 0.5) % 1.0
    vv = 0.5 - np.arcsin(np.clip(wy, -1.0, 1.0)) / math.pi
    px = np.clip(uu * (ew - 1), 0, ew - 1.001)
    py = np.clip(vv * (eh - 1), 0, eh - 1.001)
    x0 = px.astype(np.int32)
    y0 = py.astype(np.int32)
    fxm = (px - x0)[..., None]
    fym = (py - y0)[..., None]
    img = (
        equirect[y0, x0] * (1 - fxm) * (1 - fym)
        + equirect[y0, x0 + 1] * fxm * (1 - fym)
        + equirect[y0 + 1, x0] * (1 - fxm) * fym
        + equirect[y0 + 1, x0 + 1] * fxm * fym
    )
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


def save_previews(scene: dict, mid_path: Path, force_og: bool = False) -> None:
    """Generate preview / card / og images from the 4096 master."""
    slug = scene["slug"]
    folder = PANO_DIR / slug
    mid = Image.open(mid_path).convert("RGB")

    # Wide preview for the cover / fallback / blur-up backdrops.
    preview = mid.resize((1920, 960), Image.Resampling.LANCZOS)
    preview = preview.filter(ImageFilter.UnsharpMask(radius=0.6, percent=24, threshold=2))
    preview.save(folder / "preview.jpg", "JPEG", quality=DEFAULT_GRADE["quality_preview"], progressive=True, optimize=True)

    arr = np.asarray(mid, dtype=np.float32)
    thumb = render_view(arr, scene["h"], scene["v"], scene["fov"] + 4, 720, 450)
    thumb.save(folder / "thumb.jpg", "JPEG", quality=DEFAULT_GRADE["quality_thumb"], progressive=True, optimize=True)

    if force_og or slug == "south-gate":
        og_scene = BY_SLUG["south-gate"]
        og = render_view(arr, og_scene["h"], og_scene["v"], og_scene["fov"], 1200, 630)
        og.save(OUT_DIR / "og-cover.jpg", "JPEG", quality=86, progressive=True, optimize=True)
    del arr


def build_master(scene: dict) -> None:
    slug = scene["slug"]
    sid = scene["sourceId"]
    folder = PANO_DIR / slug
    folder.mkdir(parents=True, exist_ok=True)
    t0 = time.time()

    log(f"{slug}: loading cube faces ({sid})")
    faces = load_faces(sid)
    log(f"{slug}: stitching 6144x3072 equirectangular")
    high = stitch_equirect(faces, 6144, 3072, strip=128)
    del faces
    high = grade_panorama(high, slug)
    high.save(
        folder / "pano-6144.jpg",
        "JPEG",
        quality=DEFAULT_GRADE["quality_high"],
        progressive=True,
        optimize=True,
    )

    log(f"{slug}: exporting 4096x2048 master")
    mid = high.resize((4096, 2048), Image.Resampling.LANCZOS)
    mid = mid.filter(ImageFilter.UnsharpMask(radius=0.6, percent=26, threshold=2))
    mid.save(
        folder / "pano-4096.jpg",
        "JPEG",
        quality=DEFAULT_GRADE["quality_mid"],
        progressive=True,
        optimize=True,
    )
    del high

    save_previews(scene, folder / "pano-4096.jpg")
    log(f"{slug}: finished in {time.time() - t0:.1f}s")


def source_hotspots(source: dict) -> list[dict]:
    """Keep only the original scene-to-scene hotspots, with clean labels."""
    found: dict[str, dict] = {}
    for hot in source.get("hotspot", []):
        data = hot.get("data") or {}
        if data.get("code") != 9:
            continue
        target_id = str(data.get("sceneId") or "")
        target = BY_SOURCE.get(target_id)
        if not target or target_id == str(source.get("id")):
            continue
        icon = hot.get("icon") or {}
        found[target["slug"]] = {
            "target": target["slug"],
            "label": target["short"],
            "h": round(float(icon.get("ath", 0.0)), 2),
            "v": round(float(icon.get("atv", 0.0)), 2),
        }
    order = {s["slug"]: i for i, s in enumerate(SCENES)}
    return sorted(found.values(), key=lambda x: order.get(x["target"], 99))


def write_scenes(source_by_id: dict) -> None:
    route = []
    for i, s in enumerate(SCENES, start=1):
        source = source_by_id[s["sourceId"]]
        route.append(
            {
                "order": i,
                "slug": s["slug"],
                "sourceId": s["sourceId"],
                "sourceName": source.get("name", ""),
                "title": s["title"],
                "short": s["short"],
                "place": s["place"],
                "en": s["en"],
                "desc": s["desc"],
                "tags": s["tags"],
                "initial": {"h": s["h"], "v": s["v"], "fov": s["fov"]},
                "north": round(float(source.get("north", 0.0)), 2),
                "hotspots": source_hotspots(source),
                "assets": {
                    "high": f"assets/panos/{s['slug']}/pano-6144.jpg",
                    "mid": f"assets/panos/{s['slug']}/pano-4096.jpg",
                    "preview": f"assets/panos/{s['slug']}/preview.jpg",
                    "thumb": f"assets/panos/{s['slug']}/thumb.jpg",
                },
            }
        )

    data = {
        "site": {
            "brand": "云上六职",
            "college": "六安职业技术学院",
            "collegeEn": "LU'AN VOCATIONAL AND TECHNICAL COLLEGE",
            "season": "2026 · 秋",
        },
        "meta": {
            "sourceTitle": "2026年入秋的六安职业技术学院",
            "author": "婉兮",
            "authorUid": "a55jzreyea2",
            "sourceUrl": "https://www.720yun.com/vr/2f6je0wyrw1",
            "published": "2026-09-02",
            "updated": "2026-09-13",
            "tourId": "6475981",
            "officialSite": "https://www.lvtc.edu.cn",
            "officialVr": "https://www.720pai.net/tour/1b220498ee3e9411",
            "note": "本站为校园全景影像展示，非学校官方网站。全景影像版权归原作者所有。",
        },
        "route": route,
    }
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "scenes.json").write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"wrote {OUT_DIR / 'scenes.json'} ({len(route)} stops)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only", help="Comma separated slugs to rebuild")
    parser.add_argument("--previews-only", action="store_true", help="Only rebuild preview/thumb/og from existing masters")
    parser.add_argument("--skip-previews", action="store_true", help="With a full build, skip previews")
    parser.add_argument("--metadata-only", action="store_true", help="Only rewrite assets/scenes.json")
    args = parser.parse_args()

    PanoDir = PANO_DIR
    PanoDir.mkdir(parents=True, exist_ok=True)
    source = json.loads(SOURCE_JSON.read_text(encoding="utf-8"))
    sources_by_id = {str(s.get("id")): s for s in source.get("scenes", [])}

    only = None
    if args.only:
        only = {x.strip() for x in args.only.split(",") if x.strip()}
        unknown = only - set(BY_SLUG)
        if unknown:
            raise SystemExit(f"Unknown slug(s): {sorted(unknown)}")

    if args.metadata_only:
        write_scenes(sources_by_id)
        return

    for scene in SCENES:
        slug = scene["slug"]
        if only and slug not in only:
            continue
        folder = PANO_DIR / slug
        if args.previews_only:
            mid_path = folder / "pano-4096.jpg"
            if not mid_path.exists():
                raise FileNotFoundError(mid_path)
            save_previews(scene, mid_path, force_og=slug == "south-gate")
            log(f"{slug}: previews refreshed")
        else:
            build_master(scene)

    # Always refresh scenes.json when all stops exist; this also lets
    # --previews-only update views/copy without touching the masters.
    complete = all((PANO_DIR / s["slug"] / "pano-4096.jpg").exists() for s in SCENES)
    if complete:
        write_scenes(sources_by_id)
    else:
        log("scenes.json not rewritten yet: some masters are still missing")


if __name__ == "__main__":
    main()
