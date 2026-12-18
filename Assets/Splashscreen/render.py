"""Composite the splash screen burn and wordmark over the Blender render."""

import argparse
import json
import random
import subprocess
from io import BytesIO
from math import cos, pi, sin
from pathlib import Path

import cairo
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
FONT = ROOT.parents[1] / "site/src/lib/fonts/chakra-petch-latin-600-normal.woff2"
SIZE = 600
FRAMES = 90
FPS = 30
mint = (0, 1, 0.8)
dark = (2 / 255, 3 / 255, 5 / 255)
white = (0.94, 1, 1)


def smooth(t):
    t = max(0, min(1, t))
    return t * t * (3 - 2 * t)


def path(c, bolt):
    c.move_to(*bolt[0])
    for p in bolt[1:]:
        c.line_to(*p)
    c.close_path()


def line(c, x, y, u, v, width, col, a):
    c.set_source_rgba(*col, a)
    c.set_line_width(width)
    c.move_to(x, y)
    c.line_to(u, v)
    c.stroke()


def glow(c, x, y, r, col, a):
    g = cairo.RadialGradient(x, y, 0, x, y, r)
    for i in range(9):
        g.add_color_stop_rgba(i / 8, *col, a * (1 - i / 8) ** 3)
    c.set_source(g)
    c.rectangle(x - r, y - r, 2 * r, 2 * r)
    c.fill()


slope = 0.066


def burn_height(f):
    return 0.68 - 1.31 * smooth((f - 8) / 33)


def contact(bolt, f):
    # Intersect the centre of the white gradient band with the actual bolt.
    level = burn_height(f) + 0.024 * (1 + slope**2)
    heights = [y - slope * x for x, y in bolt]
    if level <= min(heights):
        return bolt[heights.index(min(heights))]
    if level >= max(heights):
        return bolt[heights.index(max(heights))]
    hits = []
    for i, (x, y) in enumerate(bolt):
        a, b = heights[i - 1], heights[i]
        if min(a, b) <= level < max(a, b):
            hits.append(x + (bolt[i - 1][0] - x) * (level - b) / (a - b))
    x = (min(hits) + max(hits)) / 2
    return x, level + slope * x


def discharge(c, bolt, f):
    x, y = contact(bolt, f)
    power = smooth((f - 9) / 6) * (1 - smooth((f - 37) / 10))
    if power:
        for w, a in [(0.21, 0.08), (0.127, 0.16), (0.061, 0.34), (0.023, 0.96)]:
            path(c, bolt)
            c.set_line_width(w)
            c.set_source_rgba(*white, a * power)
            c.stroke()
    path(c, bolt)
    h = burn_height(f)
    grad = cairo.LinearGradient(0, h, -slope, h + 1)
    for pos, color, opacity in [
        (0, white, 0),
        (0.01, white, 1),
        (0.038, white, 1),
        (0.083, (0, 0.38, 0.32), 1),
        (0.15, dark, 1),
    ]:
        grad.add_color_stop_rgba(pos, *color, opacity)
    c.set_source(grad) if f < 41 else c.set_source_rgb(*dark)
    c.fill()
    if not power:
        return
    glow(c, x, y, 0.37, white, power)
    glow(c, x, y, 0.135, white, power)
    # Anchor each spark at its birth position, with ballistic travel and a short tail.
    rng = random.Random(75)
    for _ in range(145):
        born = rng.uniform(12, 37)
        age = f - born
        speed = rng.uniform(0.028, 0.107)
        a = rng.uniform(0, 2 * pi)
        life = rng.uniform(4, 10)
        if not 0 < age < life:
            continue
        sx, sy = contact(bolt, born)

        def point(dt, sx=sx, sy=sy, speed=speed, a=a):
            return sx + dt * speed * cos(a), sy + dt * speed * sin(a) - 0.0037 * dt**2

        line(
            c,
            *point(max(0, age - 0.89)),
            *point(age),
            0.012 * (1 - age / life) + 0.003,
            white,
            power * (1 - age / life) ** 0.65,
        )


class Wordmark:
    """Attach the late discharge to the t, i, f and y of Plectrify."""

    def __init__(self):
        # Rasterize the site's wordmark at 4x for subpixel placement during the lift.
        font = ImageFont.truetype(str(FONT), 416)
        text = Image.new("RGBA", (2100, 600))
        ImageDraw.Draw(text).text(
            (1050, 300), "Plectrify", font=font, anchor="mm", fill="white"
        )
        text = text.crop(text.getbbox())
        # Sample actual letter contours so the sparks and flame roots follow the type.
        alpha = text.getchannel("A")
        edges = []
        for x in range(1, text.width - 1, 4):
            for y in range(2, text.height - 1, 2):
                if alpha.getpixel((x, y)) > 128 and alpha.getpixel((x, y - 2)) <= 128:
                    edges.append((x, y))
            if alpha.getpixel((x, 1)) > 128:
                edges.append((x, 1))

        buf = BytesIO()
        text.save(buf, format="PNG")
        buf.seek(0)
        self.word = cairo.ImageSurface.create_from_png(buf)
        self.w, self.h = text.size
        # Derive the glyph boundaries from this exact rasterization.
        self.spans = []
        prev = False
        for i, present in enumerate(alpha.getprojection()[0] + [0]):
            if present and not prev:
                start = i
            if not present and prev:
                self.spans.append((start, i))
            prev = present
        if len(self.spans) != 9:
            raise ValueError("Expected nine distinct Plectrify glyphs")
        self.contacts = {}
        for j, (left, right) in enumerate(self.spans):
            for side in (-1, 1):
                target = (left + right) / 2 + side * (right - left) * 0.28
                for lower in (False, True):

                    def cost(p, target=target, lower=lower):
                        return abs(p[0] - target) + 0.58 * (
                            self.h - p[1] if lower else p[1]
                        )

                    if lower:
                        candidates = [
                            (x, alpha.crop((x, 0, x + 1, self.h)).getbbox()[3] - 1)
                            for x in range(left, right, 3)
                        ]
                    else:
                        candidates = [p for p in edges if left <= p[0] < right]
                    self.contacts[j, side, lower] = min(candidates, key=cost)

    def paint(self, color=white, a=1):
        self.c.set_source_rgba(*color, a)
        self.c.mask_surface(self.word, 0, 0)

    def wire(self, x1, y1, x2, y2, seed, width=1):
        c = self.c
        rng = random.Random(seed)
        points = [(x1, y1)]
        for j in range(1, 15):
            u = j / 15
            points.append(
                (
                    x1 + (x2 - x1) * u,
                    y1 + (y2 - y1) * u + sin(pi * u) * (rng.uniform(-42, 42) - 33),
                )
            )
        points.append((x2, y2))
        for size, a, color in [
            (54, 0.16, mint),
            (23, 0.5, mint),
            (11, 1, mint),
            (4, 1, white),
        ]:
            c.move_to(*points[0])
            for p in points[1:]:
                c.line_to(*p)
            c.set_line_width(size * width)
            c.set_source_rgba(*color, a)
            c.stroke()

    def bridge(self, i, start, duration, a, b, height, fork=False):
        phase = (i - start) / duration
        if not 0 < phase < 1:
            return
        power = sin(pi * phase) ** 0.8
        side = 1 if b > a else -1
        x, y = self.contacts[a, side, height < 0]
        u, v = self.contacts[b, -side, height < 0]
        # A persistent main path with finer, faster changing branches.
        seed = 127 * a + 991 * b
        rng = random.Random(seed)
        points = [(x, y)]
        steps = max(10, int(abs(x - u) / 14))
        for k in range(1, steps):
            t = k / steps
            jitter = rng.uniform(-31, 31) + 17 * sin(k * 2.7 + i * 1.7)
            points.append(
                (
                    x + (u - x) * t,
                    y + (v - y) * t + sin(pi * t) ** 0.65 * (jitter - height),
                )
            )
        points.append((u, v))
        c = self.c
        for width, alpha, color in [
            (73, 0.085, mint),
            (36, 0.22, mint),
            (13, 0.98, mint),
            (5, 1, white),
        ]:
            c.move_to(*points[0])
            for point in points[1:]:
                c.line_to(*point)
            c.set_line_width(width * power)
            c.set_source_rgba(*color, alpha * power)
            c.stroke()
        if fork:
            px, py = points[steps // 2]
            self.wire(
                px, py, *self.contacts[b, side, False], seed + i // 2, 0.65 * power
            )
            self.wire(
                px, py, *self.contacts[a, -side, False], seed - i // 2, 0.52 * power
            )
        for j, (px, py) in [(a, (x, y)), (b, (u, v))]:
            left, right = self.spans[j]
            c.save()
            c.rectangle(left, 0, right - left, self.h)
            c.clip()
            self.paint(mint, (0.85 if j == a else 0.42) * power)
            c.restore()
            glow(self.c, px, py, 190, mint, 0.8 * power)
            glow(self.c, px, py, 63, white, power)

    def accent(self, i, start, duration, a, b, rise):
        phase = (i - start) / duration
        if not 0 < phase < 1:
            return
        power = sin(pi * phase)
        below = rise < 0
        x, y = self.contacts[a, 1, below]
        u, v = self.contacts[b, -1, below]
        c = self.c
        for width, alpha, color in [
            (34, 0.13, mint),
            (14, 0.53, mint),
            (6, 1, mint),
            (2, 1, white),
        ]:
            c.move_to(x, y)
            for k in range(1, 13):
                t = k / 12
                jitter = 13 * sin(2.4 * k + i * 0.87) + 8 * cos(4.1 * k - i * 0.46)
                c.line_to(
                    x + t * (u - x), y + t * (v - y) + sin(pi * t) * (jitter - rise)
                )
            c.set_line_width(width * (0.35 + 0.65 * power))
            c.set_source_rgba(*color, alpha * power)
            c.stroke()
        glow(self.c, x, y, 114, mint, 0.68 * power)
        glow(self.c, u, v, 114, mint, 0.68 * power)

    def draw(self, ctx, i):
        self.c = ctx
        ctx.translate(-self.w / 2, -self.h / 2)
        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        self.paint()
        if not 60 < i < 83:
            return
        self.bridge(i, 60, 13, 4, 6, 84, True)
        self.bridge(i, 67, 13, 6, 8, 66)
        self.accent(i, 71, 11, 7, 8, -54)
        x, y = self.contacts[6, 1, False]
        power = smooth((i - 62) / 6) * (1 - smooth((i - 70) / 10))
        glow(self.c, x, y, 205, mint, 0.83 * power)
        glow(self.c, x, y, 72, white, 0.92 * power)


def frame(folder, motion, wordmark, i, size=SIZE):
    # The composition is laid out on a 600 px canvas and drawn at `size`; the
    # plates must have been rendered at that size (plates.py's percentage).
    k = size / SIZE
    # The bolt and sparks share the same camera projection as the pick.
    f = min(i, 39)
    mark = cairo.ImageSurface.create_from_png(str(folder / f"{f + 1:04d}.png"))
    if mark.get_width() != size:
        raise ValueError(f"The plates are {mark.get_width()} px; render them at {size}")
    if i >= 11:
        c = cairo.Context(mark)
        c.scale(k, k)
        c.translate(300, 300)
        c.scale(SIZE / 2.85, SIZE / 2.85)
        c.transform(cairo.Matrix(*motion["frames"][f]))
        c.set_line_join(cairo.LINE_JOIN_ROUND)
        c.set_line_cap(cairo.LINE_CAP_ROUND)
        discharge(c, motion["bolt"], 9 + (i - 11) * 0.95)
    initial_scale, final_scale = 1.28, 0.69
    initial_y, offset = 313, 320
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    ctx = cairo.Context(surface)
    ctx.scale(k, k)
    ctx.set_source_rgb(*dark)
    ctx.paint()
    # Start in motion, ease out over 2.7 s, then hold the final framing.
    move = 1 - max(0, 1 - i / 81) ** 2.2
    scale = initial_scale + (final_scale - initial_scale) * move
    ctx.translate(300, initial_y + (234 - initial_y) * move)
    ctx.scale(scale, scale)
    ctx.save()
    ctx.scale(1 / k, 1 / k)
    ctx.set_source_surface(mark, -300 * k, -300 * k)
    ctx.get_source().set_filter(cairo.FILTER_BEST)
    ctx.paint()
    ctx.restore()
    ctx.translate(0, offset)
    ctx.scale(0.25 / final_scale, 0.25 / final_scale)
    wordmark.draw(ctx, i)
    return surface


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plates", type=Path, help="Directory written by plates.py")
    parser.add_argument("output", type=Path, help="Destination .mp4, .webp or .png")
    parser.add_argument(
        "--frame",
        type=int,
        default=89,
        choices=range(FRAMES),
        metavar="0..89",
        help="PNG frame, defaults to the final lockup",
    )
    parser.add_argument(
        "--size",
        type=int,
        default=SIZE,
        help="Output size in px; the plates must match (600 by default)",
    )
    args = parser.parse_args()
    motion = json.loads((args.plates / "motion.json").read_text())
    wordmark = Wordmark()
    args.output.parent.mkdir(exist_ok=True, parents=True)
    if args.output.suffix == ".png":
        frame(args.plates, motion, wordmark, args.frame, args.size).write_to_png(
            str(args.output)
        )
        return
    if args.output.suffix not in (".mp4", ".webp"):
        parser.error("Choose an .mp4, .webp or .png output file")
    if args.output.suffix == ".webp":
        # The app's animation, encoded once from the rendered frames rather
        # than from the MP4, which would compress it twice. Plays once and
        # stays on its last frame.
        # Lossless: lossy WebP blotches the pick's flat mint into visible
        # blocks and smears the dark sparks, at any quality.
        encoder = [
            "-c:v",
            "libwebp_anim",
            "-lossless",
            "1",
            "-quality",
            "100",
            "-compression_level",
            "6",
            "-loop",
            "1",
        ]
    else:
        encoder = [
            "-c:v",
            "libx264",
            "-threads",
            "6",
            "-crf",
            "13",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
        ]
    command = [
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgra",
        "-s",
        f"{args.size}x{args.size}",
        "-r",
        str(FPS),
        "-i",
        "-",
        *encoder,
        str(args.output),
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as ffmpeg:
        for i in range(FRAMES):
            ffmpeg.stdin.write(frame(args.plates, motion, wordmark, i, args.size).get_data())
        ffmpeg.stdin.close()
        if ffmpeg.wait():
            raise subprocess.CalledProcessError(ffmpeg.returncode, command)


if __name__ == "__main__":
    main()
