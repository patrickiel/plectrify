"""The rack's built-in background pictures (issue #92). Procedural: every
pixel is computed here, so there is nothing to license and nothing to credit.

Regenerate with numpy, Pillow and scipy installed:

    python3 ui/scripts/generate-backgrounds.py ui/public/backgrounds [name ...]

Writes <name>.webp (2560x1440) and <name>.preview.webp (480x270, the
Settings picker's tile). The live effects' previews are stills of their
shaders, not made here."""

import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, zoom
from scipy.spatial import cKDTree

W, H = 2560, 1440
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
U, V = xx / W, yy / H


def C(*rgb):
    return np.array(rgb, np.float32) / 255


def vnoise(rng, cell, h=H, w=W):
    cell = max(cell, 1.0)
    g = rng.random((int(h / cell) + 4, int(w / cell) + 4)).astype(np.float32)
    return zoom(g, cell, order=3)[:h, :w]


def fbm(rng, cell, octaves=5, persist=0.5, h=H, w=W):
    out, amp, tot = np.zeros((h, w), np.float32), 1.0, 0.0
    for _ in range(octaves):
        out += amp * vnoise(rng, cell, h, w)
        tot += amp
        amp *= persist
        cell /= 2
    return out / tot


def noise1d(rng, n, cell):
    g = rng.random(int(n / cell) + 4)
    return np.interp(np.arange(n) / cell, np.arange(len(g)), g).astype(np.float32)


def norm(a):
    a = a - a.min()
    return a / max(a.max(), 1e-6)


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    pos = np.array([s[0] for s in stops], np.float32)
    cols = np.array([s[1] for s in stops], np.float32) / 255
    return np.stack([np.interp(t, pos, cols[:, c]) for c in range(3)], -1).astype(np.float32)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def curve_dist(pts):
    """Distance (px) from every pixel to a densely sampled polyline."""
    m = np.zeros((H, W), bool)
    p = np.round(pts).astype(int)
    ok = (p[:, 0] >= 0) & (p[:, 0] < W) & (p[:, 1] >= 0) & (p[:, 1] < H)
    m[p[ok, 1], p[ok, 0]] = True
    return distance_transform_edt(~m).astype(np.float32)


def dense(pts, step=0.4):
    pts = np.asarray(pts, np.float32)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    t = np.arange(0, s[-1], step)
    return np.stack([np.interp(t, s, pts[:, 0]), np.interp(t, s, pts[:, 1])], 1)


def finish(img, grain=0.022, ca=2.0, vig=0.55, name=None):
    """Photographic finish: lens vignette, lateral chromatic aberration,
    luminance grain, gentle toe/shoulder."""
    d2 = ((U - 0.5) * 1.15) ** 2 + (V - 0.5) ** 2
    img = img * (1 - vig * np.clip(d2 / 0.55, 0, 1) ** 1.3)[..., None]
    if ca:
        cx, cy = W / 2, H / 2
        for ch, k in ((0, ca), (2, -ca)):
            s = 1 + k / W
            img[..., ch] = map_coordinates(img[..., ch], [cy + (yy - cy) / s, cx + (xx - cx) / s], order=1, mode="nearest")
    rng = np.random.default_rng(99)
    g = gaussian_filter(rng.standard_normal((H, W)).astype(np.float32), 0.65) * 2.2
    lum = img.mean(-1, keepdims=True)
    img = img + g[..., None] * grain * (0.35 + np.sqrt(np.clip(lum, 0, 1)))
    img = np.clip(img, 0, None)
    img = img / (1 + img * 0.15) * 1.15  # soft shoulder
    save(name, img)


def save(name, img):
    im = Image.fromarray((np.clip(img, 0, 1) ** (1 / 1.0) * 255 + 0.5).astype(np.uint8), "RGB")
    im.save(OUT / f"{name}.webp", "WEBP", quality=82, method=6)
    im.resize((480, 270), Image.LANCZOS).save(OUT / f"{name}.preview.webp", "WEBP", quality=85)
    print(name, (OUT / f"{name}.webp").stat().st_size // 1024, "KB", flush=True)


def tonemap(img, e=1.0):
    return 1 - np.exp(-img * e)


# ---------------------------------------------------------------- 1 stage
# One stage, several lighting plots. Each variant is a rig a lighting designer
# would actually hang: where the fixtures are, where they aim, what colour.
#   fixtures: (x as a fraction of W, mount "top"/"floor", aim, rgb, gain, spread)
#             aim is radians from straight down (top) or straight up (floor),
#             or None to aim at the plot's target.
STAGES = {
    # Blue wash from the truss, one amber solo spot.
    "stage": dict(
        seed=11, target=(0.44, 1.25), haze=1.0,
        fixtures=[(f, "top", None, (70, 120, 255), 1.0, 0.16) for f in (0.12, 0.27, 0.58, 0.73, 0.88)]
        + [(0.43, "top", np.deg2rad(-14), (255, 168, 70), 1.25, 0.11)],
        pool=(0.36, (255, 160, 70)), floor=(70, 110, 255), rim=(90, 120, 255),
        bg=[(0, (3, 4, 10)), (0.7, (6, 7, 16)), (1, (10, 9, 18))],
    ),
    # A rock club: deep red wash, a hard white spot on the singer.
    "stage-red": dict(
        seed=23, target=(0.5, 1.3), haze=1.15,
        fixtures=[(f, "top", None, (255, 40, 38), 0.95, 0.15) for f in (0.1, 0.24, 0.38, 0.62, 0.76, 0.9)]
        + [(0.52, "top", np.deg2rad(4), (255, 236, 215), 1.35, 0.085)],
        pool=(0.55, (255, 230, 205)), floor=(255, 50, 40), rim=(255, 60, 50),
        bg=[(0, (8, 2, 3)), (0.7, (12, 4, 5)), (1, (16, 6, 7))],
    ),
    # A small room: three warm tungsten pars in thick haze.
    "stage-tungsten": dict(
        seed=37, target=(0.5, 1.2), haze=1.45,
        fixtures=[(0.3, "top", np.deg2rad(9), (255, 160, 75), 1.1, 0.2),
                  (0.5, "top", np.deg2rad(0), (255, 185, 110), 1.2, 0.18),
                  (0.7, "top", np.deg2rad(-9), (255, 150, 70), 1.1, 0.2)],
        pool=(0.5, (255, 170, 90)), floor=(255, 140, 60), rim=(255, 170, 90),
        bg=[(0, (8, 5, 3)), (0.7, (12, 8, 5)), (1, (15, 10, 7))],
    ),
    # Arena: beams crossing from either side of the truss, magenta and teal.
    "stage-cross": dict(
        seed=51, target=(0.5, 1.2), haze=1.1,
        fixtures=[(f, "top", np.deg2rad(a), c, 1.0, 0.07)
                  for f, a, c in ((0.08, 30, (255, 50, 200)), (0.22, 24, (40, 230, 230)),
                                  (0.36, 18, (255, 50, 200)), (0.64, -18, (255, 50, 200)),
                                  (0.78, -24, (40, 230, 230)), (0.92, -30, (255, 50, 200)))],
        pool=None, floor=(150, 60, 220), rim=(180, 80, 255),
        bg=[(0, (5, 3, 10)), (0.7, (8, 5, 15)), (1, (11, 7, 18))],
    ),
    # Uplights: a row of floor cans fanning violet beams up into the haze.
    "stage-uplight": dict(
        seed=67, target=(0.5, -0.5), haze=1.2,
        fixtures=[(f, "floor", np.deg2rad(a), (120, 70, 255), 0.95, 0.1)
                  for f, a in ((0.1, 22), (0.26, 11), (0.42, 4), (0.58, -4), (0.74, -11), (0.9, -22))],
        pool=None, floor=(110, 70, 255), rim=(140, 90, 255), truss=False,
        bg=[(0, (4, 3, 10)), (0.7, (7, 5, 15)), (1, (9, 7, 18))],
    ),
    # Between songs: an empty stage and one cold white downlight.
    "stage-single": dict(
        seed=79, target=(0.5, 1.0), haze=0.9,
        fixtures=[(0.5, "top", 0.0, (210, 225, 255), 1.3, 0.13)],
        pool=(0.5, (215, 228, 255)), floor=(60, 70, 100), rim=(190, 205, 255),
        bg=[(0, (2, 3, 5)), (0.7, (4, 5, 8)), (1, (6, 7, 10))],
    ),
}


def stage(name="stage"):
    plot = STAGES[name]
    rng = np.random.default_rng(plot["seed"])
    img = ramp(V, plot["bg"])
    haze = (0.35 + 0.9 * fbm(rng, 420, 5) ** 1.4) * plot["haze"]
    # Haze has texture at more than one scale: broad drifts (above) and finer
    # curls of smoke the beams catch. No sparkling dust motes — at this size
    # they read as noise on a render, not as air.
    curls = fbm(rng, 70, 4) ** 2 * 1.6
    light = np.zeros((H, W, 3), np.float32)
    truss_y, floor_y = 92, 0.86 * H
    tx, ty = plot["target"][0] * W, plot["target"][1] * H
    fixtures = []
    for fx, mount, aim, rgb, gain, spread in plot["fixtures"]:
        x0, y0 = fx * W, truss_y if mount == "top" else floor_y
        if aim is None:
            ang = np.arctan2(tx - x0, ty - y0) + rng.uniform(-0.05, 0.05)
        else:
            ang = aim if mount == "top" else np.pi - aim
        fixtures.append((x0, y0, ang, C(*rgb), gain, spread, mount))

    for x0, y0, ang, col, gain, spread, mount in fixtures:
        dx, dy = np.sin(ang), np.cos(ang)
        px, py = xx - x0, yy - y0
        along = px * dx + py * dy
        perp = px * dy - py * dx
        width = 10 + np.clip(along, 0, None) * spread
        rel = perp / width
        shafts = noise1d(rng, 4001, 7)
        # A few broad shafts across the beam, as a real lens throws them, not
        # fine streaks — those read as brushed metal.
        sh = np.interp(np.clip(rel * 110 + 2000, 0, 4000), np.arange(4001), shafts)
        prof = np.exp(-rel**2 * 1.6) * (0.72 + 0.4 * sh)
        fall = np.exp(-np.clip(along, 0, None) / 1700) * (along > 0)
        beam = prof * fall * gain
        light += (beam * haze * (0.38 + 0.3 * curls))[..., None] * col
        # Lens and its bloom, with a faint anamorphic streak.
        ly = y0 + (8 if mount == "top" else -6)
        r2 = (xx - x0) ** 2 + (yy - ly) ** 2
        light += (np.exp(-r2 / (2 * 9**2)) * 3 + np.exp(-r2 / (2 * 60**2)) * 0.5)[..., None] * col * gain
        streak = np.exp(-((yy - ly) / 2.5) ** 2) * np.exp(-np.abs(xx - x0) / 260) * 0.25
        light += streak[..., None] * col * gain

    # Floor, and the spot's pool where there is one.
    floor = smooth(0.80, 0.86, V)
    if plot["pool"]:
        px, rgb = plot["pool"]
        pool = np.exp(-(((xx - px * W) / 420) ** 2 + ((yy - 0.93 * H) / 70) ** 2))
        light += (pool * floor)[..., None] * C(*rgb) * 0.9
    light += (floor * np.exp(-((V - 0.86) / 0.05) ** 2) * 0.25)[..., None] * C(*plot["floor"])
    img = img + light

    # Truss: two chords with a zig-zag lattice, silhouetted, and the cans.
    if plot.get("truss", True):
        truss = np.zeros((H, W), np.float32)
        for y in (truss_y - 30, truss_y - 4):
            truss = np.maximum(truss, np.exp(-((yy - y) / 3.2) ** 2))
        ph = (xx % 56) / 56
        zig = truss_y - 30 + 26 * np.where(ph < 0.5, ph * 2, 2 - ph * 2)
        truss = np.maximum(truss, np.exp(-((yy - zig) / 1.6) ** 2) * ((yy > truss_y - 32) & (yy < truss_y - 2)))
        for x0, _, _, _, _, _, mount in fixtures:
            if mount == "top":
                can = (np.abs(xx - x0) < 22) & (yy > truss_y - 4) & (yy < truss_y + 4)
                truss = np.maximum(truss, can.astype(np.float32))
        img = img * (1 - 0.92 * truss[..., None])

    # Floor cans, for an uplight plot, silhouetted with a faint rim.
    sil = np.zeros((H, W), np.float32)
    for x0, y0, _, _, _, _, mount in fixtures:
        if mount == "floor":
            sil = np.maximum(sil, ((np.abs(xx - x0) < 26) & (yy > y0 - 6) & (yy < y0 + 22)).astype(np.float32))
    sil = gaussian_filter(sil, 1.2)
    rim = np.clip(gaussian_filter(sil, 6) - sil, 0, 1) * 1.4
    img = img * (1 - 0.96 * sil[..., None]) + rim[..., None] * C(*plot["rim"]) * 0.35

    finish(tonemap(img, 1.25), name=name)


# ---------------------------------------------------------------- 2 bokeh
def bokeh():
    rng = np.random.default_rng(22)
    img = ramp(V, [(0, (6, 5, 9)), (0.6, (10, 7, 9)), (1, (5, 4, 7))])
    pal = [(C(255, 176, 96), 5), (C(255, 214, 160), 3), (C(255, 140, 60), 2), (C(110, 170, 255), 1), (C(255, 110, 140), 0.6)]
    cols = [p[0] for p in pal]
    wts = np.array([p[1] for p in pal]); wts /= wts.sum()
    lights = []
    # Three draped strings of lights, plus scatter, at three depths.
    for depth, n, rr, aa in ((0, 70, (10, 22), 0.55), (1, 40, (40, 80), 0.28), (2, 12, (150, 260), 0.12)):
        for _ in range(n):
            if rng.random() < 0.7:
                k = rng.integers(3)
                x = rng.uniform(-0.05, 1.05)
                y = (0.22 + 0.17 * k) + 0.09 * np.cosh((x - (0.3 + 0.2 * k)) * 2.2) - 0.09
                y += rng.normal(0, 0.012 + 0.03 * depth)
            else:
                x, y = rng.uniform(-0.05, 1.05), rng.uniform(0.05, 0.95)
            lights.append((x * W, y * H, rng.uniform(*rr), cols[rng.choice(len(cols), p=wts)], aa * rng.uniform(0.4, 1.2)))
    acc = np.zeros((H, W, 3), np.float32)
    for cx, cy, r, col, a in lights:
        # Mechanical vignetting: discs near the frame edge become cat's eyes.
        off = np.array([W / 2 - cx, H / 2 - cy]) / np.hypot(W / 2, H / 2)
        shift = off * r * 0.55 * np.linalg.norm(off)
        pad = int(r * 1.1) + 4
        x0, x1 = int(max(cx - pad, 0)), int(min(cx + pad, W))
        y0, y1 = int(max(cy - pad, 0)), int(min(cy + pad, H))
        if x1 <= x0 or y1 <= y0:
            continue
        X, Y = xx[y0:y1, x0:x1] - cx, yy[y0:y1, x0:x1] - cy
        d = np.hypot(X, Y) / r
        d2 = np.hypot(X - shift[0] * 2, Y - shift[1] * 2) / (r * 1.15)
        for ch, k in ((0, 1.015), (1, 1.0), (2, 0.985)):
            dd = d / k
            disc = np.clip((1 - dd) * r / 1.8, 0, 1) * np.clip((1 - d2) * r / 1.8, 0, 1)
            edge = 1 + 0.5 * smooth(0.7, 0.98, dd)
            onion = 1 + 0.05 * np.sin(dd * 26)
            acc[y0:y1, x0:x1, ch] += disc * edge * onion * a * col[ch]
    acc = gaussian_filter(acc, (1.2, 1.2, 0))
    glow = gaussian_filter(acc, (60, 60, 0)) * 0.6
    finish(tonemap(img + acc + glow, 1.3), grain=0.026, name="bokeh")


# ---------------------------------------------------------------- 3 smoke
def smoke():
    rng = np.random.default_rng(33)
    h2, w2 = H // 2, W // 2
    q1, q2 = fbm(rng, 260, 4, h=h2, w=w2), fbm(rng, 260, 4, h=h2, w=w2)
    yh, xh = np.mgrid[0:h2, 0:w2].astype(np.float32)
    r1, r2 = fbm(rng, 180, 4, h=h2, w=w2), fbm(rng, 180, 4, h=h2, w=w2)
    wx = xh + (q1 - 0.5) * 520 + (r1 - 0.5) * 160
    wy = yh + (q2 - 0.5) * 520 + (r2 - 0.5) * 160 - xh * 0.25
    base = fbm(rng, 220, 6, 0.55, h=h2, w=w2)
    n = map_coordinates(base, [np.clip(wy, 0, h2 - 1), np.clip(wx, 0, w2 - 1)], order=1)
    ridged = (1 - np.abs(norm(n) * 2 - 1)) ** 5
    soft = norm(n) ** 2
    dens = zoom(ridged * 0.9 + soft * 0.35, 2, order=1)[:H, :W]
    # Smoke rises from the lower right and thins out towards the top left.
    plume = smooth(-0.2, 0.9, (U * 0.7 + V * 0.9) - 0.15)
    dens = dens * plume
    # One shaft of cold light from the upper left; a warm kicker from below.
    ang = np.deg2rad(32)
    perp = (xx - 0.1 * W) * np.cos(ang) - (yy + 0.1 * H) * np.sin(ang)
    shaft = np.exp(-(perp / 520) ** 2)
    kick = np.exp(-(((U - 0.85) / 0.35) ** 2 + ((V - 1.05) / 0.35) ** 2))
    img = ramp(V, [(0, (3, 4, 6)), (1, (2, 3, 5))])
    img += (dens * (0.12 + shaft * 1.1))[..., None] * C(150, 190, 230)
    img += (dens * kick * 0.9)[..., None] * C(255, 120, 70)
    img += (shaft * 0.04)[..., None] * C(120, 160, 220)
    finish(tonemap(img, 1.2), grain=0.03, name="smoke")


# ---------------------------------------------------------------- 4 tolex
def tolex():
    rng = np.random.default_rng(44)
    cell = 11.0
    n = int(W * H / cell**2)
    pts = np.stack([rng.uniform(-20, W + 20, n), rng.uniform(-20, H + 20, n)], 1)
    tree = cKDTree(pts)
    q = np.stack([xx.ravel(), yy.ravel()], 1)
    d, _ = tree.query(q, k=2, workers=-1)
    f1, f2 = d[:, 0].reshape(H, W), d[:, 1].reshape(H, W)
    pebble = np.clip((f2 - f1) / cell, 0, 1) ** 0.6
    hgt = gaussian_filter(pebble, 1.0) * 1.0 + fbm(rng, 90, 3) * 0.8
    gy, gx = np.gradient(hgt)
    nx, ny, nz = -gx * 6, -gy * 6, np.ones_like(gx)
    nl = np.sqrt(nx**2 + ny**2 + nz**2)
    nx, ny, nz = nx / nl, ny / nl, nz / nl
    # Key light up-left and in front; a cool fill from the right.
    L = np.array([-0.45, -0.55, 0.7]); L /= np.linalg.norm(L)
    diff = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
    Hv = L + np.array([0, 0, 1]); Hv /= np.linalg.norm(Hv)
    spec = np.clip(nx * Hv[0] + ny * Hv[1] + nz * Hv[2], 0, 1) ** 40
    pool = np.exp(-(((U - 0.32) / 0.55) ** 2 + ((V - 0.25) / 0.6) ** 2))
    img = C(16, 15, 14) * (0.25 + 0.9 * diff * pool)[..., None]
    img += (spec * pool * 0.22)[..., None] * C(220, 225, 235)
    img += (np.clip(nx, 0, 1) * 0.03 * (1 - pool))[..., None] * C(80, 110, 160)
    # Piping, three quarters down: a cream cord casting a soft shadow.
    py = 0.76 * H
    t = (yy - py) / 7
    cord = np.clip(1 - t**2, 0, 1)
    shadow = np.exp(-(((yy - py - 10) / 9) ** 2)) * 0.8
    img *= (1 - shadow * (np.abs(t) > 1))[..., None]
    cord_light = (0.35 + 0.65 * np.clip(-t * 0.6 + np.sqrt(np.clip(1 - t**2, 0, 1)), 0, 1)) * (0.5 + 0.7 * pool)
    twist = 0.9 + 0.1 * np.sin((xx + yy * 0.0) / 5.0 + t * 2)
    img = np.where((np.abs(t) <= 1)[..., None], (cord * cord_light * twist)[..., None] * C(205, 190, 150) * 0.55 + img * (1 - cord[..., None]), img)
    finish(img, grain=0.012, ca=1.0, vig=0.6, name="tolex")


PICTURES = {"bokeh": bokeh, "smoke": smoke, "tolex": tolex, **{n: (lambda n=n: stage(n)) for n in STAGES}}

for name in sys.argv[2:] or list(PICTURES):
    PICTURES[name]()
