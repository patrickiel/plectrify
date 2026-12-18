"""Render every raster icon from Assets/PlectrifyLogoCutout.svg.

The SVG is the source of the mark; the PNGs and ICOs below are exports of it,
kept in the repo because the native build, the site and the app's page load
them as files. Rebuild them all after changing the SVG:

    /usr/bin/python3 Assets/icons.py

Needs Pycairo and Pillow, the same as Assets/Splashscreen/render.py.

The pick's ink is 963/1024 of the canvas height, centred, on transparency, at
every size. cmake/MakeMacAppIcon.cmake measured that margin to put the mac icon
on Apple's grid: change it here and re-measure PLECTRIFY_ICON_GRID_CANVAS there.
"""

import re
from io import BytesIO
from pathlib import Path

import cairo
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "Assets/PlectrifyLogoCutout.svg"
INK = 963 / 1024

PNGS = {
    "Assets/PlectrifyIcon.png": 1024,
    "Assets/PlectrifyIconSmall.png": 64,
}
for web in ("site/static", "ui/public"):
    PNGS |= {
        f"{web}/favicon-32.png": 32,
        f"{web}/apple-touch-icon.png": 180,
        f"{web}/icon-192.png": 192,
        f"{web}/icon-512.png": 512,
    }
ICOS = ["site/static/favicon.ico", "ui/public/favicon.ico"]
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]
SVG_COPIES = ["site/static/favicon.svg", "ui/public/favicon.svg"]


def parse(svg):
    """The mark's paths: M, C and Z with absolute coordinates, as written."""
    d = " ".join(re.findall(r'\sd="([^"]+)"', svg))
    fill = re.search(r'fill="(#[0-9A-Fa-f]{6})"', svg).group(1)
    vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', svg).group(1).split()]
    tokens = re.findall(r"[MCZ]|-?\d*\.?\d+", d)
    return tokens, tuple(int(fill[i : i + 2], 16) / 255 for i in (1, 3, 5)), vb


def trace(c, tokens):
    i, cmd = 0, None
    while i < len(tokens):
        if tokens[i] in "MCZ":
            cmd = tokens[i]
            i += 1
            if cmd == "Z":
                c.close_path()
                continue
        n = [float(v) for v in tokens[i : i + (6 if cmd == "C" else 2)]]
        if cmd == "C":
            c.curve_to(*n)
            i += 6
        else:
            (c.move_to if cmd == "M" else c.line_to)(*n)
            i += 2
            cmd = "L"  # further pairs after M are implicit line-tos


def render(size, tokens, colour, vb):
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    c = cairo.Context(surface)
    s = size * INK / vb[3]
    c.translate(size / 2, size / 2)
    c.scale(s, s)
    c.translate(-(vb[0] + vb[2] / 2), -(vb[1] + vb[3] / 2))
    trace(c, tokens)
    c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    c.set_source_rgb(*colour)
    c.fill()
    buffer = BytesIO()
    surface.write_to_png(buffer)
    return Image.open(BytesIO(buffer.getvalue()))


def main():
    svg = SOURCE.read_text()
    tokens, colour, vb = parse(svg)
    for path, size in PNGS.items():
        render(size, tokens, colour, vb).save(ROOT / path, optimize=True)
    frames = [render(n, tokens, colour, vb) for n in ICO_SIZES]
    for path in ICOS:
        frames[-1].save(
            ROOT / path,
            sizes=[(n, n) for n in ICO_SIZES],
            append_images=frames[:-1],
        )
    for path in SVG_COPIES:
        (ROOT / path).write_text(svg)


if __name__ == "__main__":
    main()
