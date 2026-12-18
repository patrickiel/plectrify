"""The rack's photographic background pictures (issue #92), all CC0 — public
domain, free to redistribute, no attribution required (credited in
THIRD_PARTY_NOTICES.md anyway):

- surfaces from Poly Haven (https://polyhaven.com), whose textures are all CC0;
- concert crowds from Wikimedia Commons, Unsplash's early photos, which were
  published CC0 (each file page on Commons records it).

Each photo is cropped to 16:9 from its centre as it is; each texture's 4K
diffuse map is cropped to 16:9 from its centre, given a soft
key light and vignette so it reads as a lit surface rather than a flat scan,
and written beside the procedural pictures:

    python3 ui/scripts/fetch-texture-backgrounds.py ui/public/backgrounds <download-dir> [id ...]

Writes <file>.webp (2560x1440) and <file>.preview.webp (480x270). The ids and
names here must match BUILTIN_BACKGROUNDS in ui/src/lib/engine/rackBackground.ts.
"""

import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

W, H = 2560, 1440
# Poly Haven refuses Python's default user agent.
HEADERS = {"User-Agent": "plectrify-background-fetch/1.0"}


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=120)

# Poly Haven ids. The file name is the id with dashes; the display
# name lives in rackBackground.ts.
# (file name, Wikimedia Commons file title).
CROWDS = [
    ("crowd-sold-out", "Sold-out concert in Montreal (Unsplash).jpg"),
    ("crowd-red", "Suspended stage in red light (Unsplash).jpg"),
    ("crowd-wings", "Two-man band (Unsplash).jpg"),
    ("crowd-hands", "Concert crowd (Unsplash).jpg"),
    ("crowd-beams", "Smoke and light beams (Unsplash).jpg"),
    ("crowd-waiting", "Waiting for the concert to start (Unsplash).jpg"),
]

TEXTURES = [
    "teak_veneer",
    "wood_plank_wall",
    "blue_metal_plate",
    "red_brick",
]


def diffuse_url(asset):
    with fetch(f"https://api.polyhaven.com/files/{asset}") as r:
        files = json.load(r)
    # Most name the colour map Diffuse; a few call their colourways coll1,
    # coll2…, of which the first is the default.
    for key in ("Diffuse", "diffuse", "Color", "albedo", "coll1"):
        if key in files:
            for res in ("4k", "2k"):
                if res in files[key]:
                    return files[key][res]["jpg"]["url"]
    raise RuntimeError(f"{asset}: no diffuse map")


def commons_url(title):
    """A 2880-wide rendering of a Commons file, and its licence."""
    q = urllib.parse.urlencode({
        "action": "query", "titles": "File:" + title, "prop": "imageinfo",
        "iiprop": "url|extmetadata", "iiurlwidth": 2880, "format": "json"})
    with fetch("https://commons.wikimedia.org/w/api.php?" + q) as r:
        page = next(iter(json.load(r)["query"]["pages"].values()))
    info = page["imageinfo"][0]
    licence = info["extmetadata"]["LicenseShortName"]["value"]
    if "cc0" not in licence.lower():
        raise RuntimeError(f"{title}: licence is {licence}, not CC0")
    return info["thumburl"]


def save_picture(im, out, name):
    im.save(out / f"{name}.webp", "WEBP", quality=74, method=6)
    im.resize((480, 270), Image.LANCZOS).save(out / f"{name}.preview.webp", "WEBP", quality=82)
    print(name, (out / f"{name}.webp").stat().st_size // 1024, "KB", flush=True)


def crop_16_9(im):
    w, h = im.size
    if w * 9 > h * 16:
        cw = round(h * 16 / 9)
        left = (w - cw) // 2
        return im.crop((left, 0, left + cw, h))
    ch = round(w * 9 / 16)
    top = (h - ch) // 2
    return im.crop((0, top, w, top + ch))


def build_crowd(name, title, out, cache):
    src = cache / f"{name}.jpg"
    if not src.exists():
        with fetch(commons_url(title)) as r:
            src.write_bytes(r.read())
    im = crop_16_9(Image.open(src).convert("RGB")).resize((W, H), Image.LANCZOS)
    save_picture(im, out, name)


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
    im = crop_16_9(Image.open(src).convert("RGB")).resize((W, H), Image.LANCZOS)
    im = Image.fromarray(light(np.asarray(im, np.float32)).astype(np.uint8))
    save_picture(im, out, asset.replace("_", "-"))


if __name__ == "__main__":
    out, cache = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    wanted = set(sys.argv[3:])
    for name, title in CROWDS:
        if not wanted or name in wanted:
            build_crowd(name, title, out, cache)
    for asset in TEXTURES:
        if not wanted or asset in wanted:
            build(asset, out, cache)
