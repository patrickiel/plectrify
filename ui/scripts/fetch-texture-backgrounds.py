"""The rack's photographic background pictures (issue #92): real surfaces from
Poly Haven (https://polyhaven.com), whose textures are all CC0 — public domain,
free to redistribute, no attribution required (credited in
THIRD_PARTY_NOTICES.md anyway).

Each texture's 4K diffuse map is cropped to 16:9 from its centre, given a soft
key light and vignette so it reads as a lit surface rather than a flat scan,
and written beside the procedural pictures:

    python3 ui/scripts/fetch-texture-backgrounds.py ui/public/backgrounds <download-dir> [id ...]

Writes <file>.webp (2560x1440) and <file>.preview.webp (480x270). The ids and
names here must match BUILTIN_BACKGROUNDS in ui/src/lib/engine/rackBackground.ts.
"""

import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

W, H = 2560, 1440
# Poly Haven refuses Python's default user agent.
HEADERS = {"User-Agent": "plectrify-background-fetch/1.0"}


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=120)

# (Poly Haven id, group). The file name is the id with dashes; the display
# name lives in rackBackground.ts.
TEXTURES = [
    # Tonewoods.
    ("rosewood_veneer1", "wood"),
    ("sapele_veneer", "wood"),
    ("white_maple_veneer", "wood"),
    ("walnut_veneer", "wood"),
    ("lacquered_cherry_wood", "wood"),
    # Floors, tables and panelling.
    ("dark_wood", "wood"),
    ("dark_paneled_wood", "wood"),
    ("herringbone_parquet", "wood"),
    ("diagonal_parquet", "wood"),
    ("old_wood_floor", "wood"),
    ("wood_table_worn", "wood"),
    ("teak_veneer", "wood"),
    ("smoked_walnut_veneer", "wood"),
    ("black_painted_planks", "wood"),
    ("wood_plank_wall", "wood"),
    ("wood_table_001", "wood"),
    ("coated_pine", "wood"),
    # Leather and cloth.
    ("brown_leather", "fabric"),
    ("fabric_leather_01", "fabric"),
    ("fabric_leather_02", "fabric"),
    ("leather_red_02", "fabric"),
    ("leather_red_03", "fabric"),
    ("velour_velvet", "fabric"),
    ("hessian_230", "fabric"),
    ("hessian_380", "fabric"),
    ("poly_wool_herringbone", "fabric"),
    ("ribbed_corduroy", "fabric"),
    ("denim_fabric", "fabric"),
    ("denim_fabric_04", "fabric"),
    ("wool_boucle", "fabric"),
    ("dirty_carpet", "fabric"),
    # Metal.
    ("metal_plate", "metal"),
    ("metal_plate_02", "metal"),
    ("blue_metal_plate", "metal"),
    ("painted_metal_shutter", "metal"),
    ("corrugated_iron", "metal"),
    ("rusty_metal", "metal"),
    ("rusty_metal_02", "metal"),
    ("rusty_metal_grid", "metal"),
    # Brick, concrete and stone.
    ("dark_brick_wall", "wall"),
    ("red_brick", "wall"),
    ("brick_wall_001", "wall"),
    ("white_bricks", "wall"),
    ("painted_brick", "wall"),
    ("factory_brick", "wall"),
    ("whitewashed_brick", "wall"),
    ("herringbone_brick", "wall"),
    ("concrete_wall_001", "wall"),
    ("brushed_concrete", "wall"),
    ("smooth_concrete_floor", "wall"),
    ("concrete_floor_painted", "wall"),
    ("grey_plaster", "wall"),
    ("rough_concrete", "wall"),
    ("hangar_concrete_floor", "wall"),
    ("terrazzo_tiles", "wall"),
]


def diffuse_url(asset):
    with fetch(f"https://api.polyhaven.com/files/{asset}") as r:
        files = json.load(r)
    # Most name the colour map Diffuse; some cloth and leather call their
    # colourways coll1, coll2…, of which the first is the default.
    for key in ("Diffuse", "diffuse", "Color", "albedo", "coll1"):
        if key in files:
            for res in ("4k", "2k"):
                if res in files[key]:
                    return files[key][res]["jpg"]["url"]
    raise RuntimeError(f"{asset}: no diffuse map")


def light(img):
    """A soft key light from the upper left and a vignette, so a flat scan
    reads as a lit surface. Gentle: the point is the material."""
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    u, v = xx / W, yy / H
    key = 1.08 - 0.22 * np.hypot((u - 0.3) * 1.2, (v - 0.2))
    d2 = ((u - 0.5) * 1.15) ** 2 + (v - 0.5) ** 2
    vig = 1 - 0.45 * np.clip(d2 / 0.55, 0, 1) ** 1.3
    lin = (img / 255.0) ** 2.2 * (key * vig)[..., None]
    return np.clip(lin, 0, 1) ** (1 / 2.2) * 255


def build(asset, out, cache):
    src = cache / f"{asset}.jpg"
    if not src.exists():
        with fetch(diffuse_url(asset)) as r:
            src.write_bytes(r.read())
    im = Image.open(src).convert("RGB")
    w, h = im.size
    ch = round(w * 9 / 16)
    top = (h - ch) // 2
    im = im.crop((0, top, w, top + ch)).resize((W, H), Image.LANCZOS)
    im = Image.fromarray(light(np.asarray(im, np.float32)).astype(np.uint8))
    name = asset.replace("_", "-")
    im.save(out / f"{name}.webp", "WEBP", quality=74, method=6)
    im.resize((480, 270), Image.LANCZOS).save(out / f"{name}.preview.webp", "WEBP", quality=82)
    print(name, (out / f"{name}.webp").stat().st_size // 1024, "KB", flush=True)


if __name__ == "__main__":
    out, cache = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    wanted = set(sys.argv[3:])
    for asset, _ in TEXTURES:
        if not wanted or asset in wanted:
            build(asset, out, cache)
