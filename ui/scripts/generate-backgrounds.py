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
def stage():
    rng = np.random.default_rng(11)
    img = ramp(V, [(0, (3, 4, 10)), (0.7, (6, 7, 16)), (1, (10, 9, 18))])
    haze = 0.35 + 0.9 * fbm(rng, 420, 5) ** 1.4
    dust = (rng.random((H, W)) > 0.9993).astype(np.float32)
    dust = gaussian_filter(dust, 0.8) * 9
    light = np.zeros((H, W, 3), np.float32)
    truss_y = 92
    target = (0.44 * W, 1.25 * H)
    fixtures = []
    for fx in (0.12, 0.27, 0.58, 0.73, 0.88):
        x0 = fx * W
        ang = np.arctan2(target[0] - x0, target[1] - truss_y) + rng.uniform(-0.05, 0.05)
        fixtures.append((x0, ang, C(70, 120, 255), 1.0, 0.16))
    fixtures.append((0.43 * W, np.deg2rad(-14), C(255, 168, 70), 1.25, 0.11))  # solo spot

    for x0, ang, col, gain, spread in fixtures:
        dx, dy = np.sin(ang), np.cos(ang)
        px, py = xx - x0, yy - truss_y
        along = px * dx + py * dy
        perp = px * dy - py * dx
        width = 10 + np.clip(along, 0, None) * spread
        rel = perp / width
        shafts = noise1d(rng, 4001, 7)
        sh = np.interp(np.clip(rel * 600 + 2000, 0, 4000), np.arange(4001), shafts)
        prof = np.exp(-rel**2 * 1.6) * (0.55 + 0.6 * sh)
        fall = np.exp(-np.clip(along, 0, None) / 1700) * (along > 0)
        beam = prof * fall * gain
        light += (beam * haze * 0.5 + beam * dust * 1.5)[..., None] * col
        # Lens and its bloom, with a faint anamorphic streak.
        r2 = (xx - x0) ** 2 + (yy - truss_y - 8) ** 2
        light += (np.exp(-r2 / (2 * 9**2)) * 3 + np.exp(-r2 / (2 * 60**2)) * 0.5)[..., None] * col * gain
        streak = np.exp(-((yy - truss_y - 8) / 2.5) ** 2) * np.exp(-np.abs(xx - x0) / 260) * 0.25
        light += streak[..., None] * col * gain

    # Floor and the spot's pool.
    floor = smooth(0.80, 0.86, V)
    pool = np.exp(-(((xx - 0.36 * W) / 420) ** 2 + ((yy - 0.93 * H) / 70) ** 2))
    light += (pool * floor)[..., None] * C(255, 160, 70) * 0.9
    light += (floor * np.exp(-((V - 0.86) / 0.05) ** 2) * 0.25)[..., None] * C(70, 110, 255)
    img = img + light

    # Truss: two chords with a zig-zag lattice, silhouetted.
    truss = np.zeros((H, W), np.float32)
    for y in (truss_y - 30, truss_y - 4):
        truss = np.maximum(truss, np.exp(-((yy - y) / 3.2) ** 2))
    ph = (xx % 56) / 56
    zig = truss_y - 30 + 26 * np.where(ph < 0.5, ph * 2, 2 - ph * 2)
    truss = np.maximum(truss, np.exp(-((yy - zig) / 1.6) ** 2) * ((yy > truss_y - 32) & (yy < truss_y - 2)))
    # Fixture cans hanging below.
    for x0, *_ in fixtures:
        can = (np.abs(xx - x0) < 22) & (yy > truss_y - 4) & (yy < truss_y + 4)
        truss = np.maximum(truss, can.astype(np.float32))
    img = img * (1 - 0.92 * truss[..., None])

    # Backline silhouettes at the edges: two stacks and a mic stand.
    sil = np.zeros((H, W), np.float32)
    stand = (np.abs(xx - 1960) < 3) & (V > 0.58)
    boom = np.abs((yy - 0.58 * H) - (xx - 1960) * -0.35) < 2.5
    boom &= (xx > 1960) & (xx < 2130)
    base = (np.abs(xx - 1960) < 60) & (V > 0.985)
    sil = np.maximum(sil, (stand | boom | base).astype(np.float32))
    sil = gaussian_filter(sil, 1.2)
    rim = np.clip(gaussian_filter(sil, 6) - sil, 0, 1) * 1.4
    img = img * (1 - 0.96 * sil[..., None]) + rim[..., None] * C(90, 120, 255) * 0.35

    finish(tonemap(img, 1.25), name="stage")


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


# ---------------------------------------------------------------- 8 neon
def neon():
    rng = np.random.default_rng(88)
    # Brick wall with recessed mortar.
    bh, bw, m = 64, 190, 9
    row = np.floor(yy / bh)
    off = (row % 2) * bw / 2 + (row * 37 % 11)
    bx, by = (xx + off) % bw, yy % bh
    dm = np.minimum.reduce([bx, bw - bx, by, bh - by])
    brickmask = smooth(m * 0.5, m * 0.5 + 3, dm)
    bid = np.floor((xx + off) / bw) * 131 + row * 17
    tone = (np.sin(bid * 12.9898) * 43758.5453) % 1
    surf = fbm(rng, 24, 4)
    alb = ramp(0.25 + 0.45 * tone + 0.35 * surf, [(0, (52, 26, 20)), (0.6, (96, 50, 38)), (1, (130, 82, 64))])
    alb = alb * brickmask[..., None] + C(60, 58, 55) * (1 - brickmask[..., None]) * 0.7
    bump = brickmask + surf * 0.3
    gy, gx = np.gradient(gaussian_filter(bump, 1.2))

    # The logo as a sign: a pick outline, a waveform inside, a smile below.
    cx, cy, S = 0.70 * W, 0.47 * H, 0.30 * H
    shape = np.ones((H, W), bool)
    for ccx, ccy, rad in ((0, 2.75, 3.75), (-1.95, -0.5, 2.9), (1.95, -0.5, 2.9)):
        shape &= np.hypot((xx - cx) / S - ccx, (yy - cy) / S - ccy) < rad - 0.18
    inside_d = distance_transform_edt(~shape).astype(np.float32)
    d_pick = np.abs(inside_d - 0.18 * S)
    xs = np.linspace(-0.78, 0.78, 900)
    env = np.exp(-((xs) / 0.32) ** 2)
    ys = -0.12 - env * 0.42 * np.sin(xs * 23) * (0.6 + 0.4 * np.cos(xs * 9))
    d_wave = curve_dist(dense(np.stack([cx + xs * S, cy + ys * S], 1)))
    th = np.linspace(np.deg2rad(205), np.deg2rad(335), 300)
    d_smile = curve_dist(dense(np.stack([cx + np.cos(th) * 0.55 * S, cy + 0.42 * S - np.sin(th) * 0.32 * S], 1)))

    tubes = np.zeros((H, W, 3), np.float32)
    light_on_wall = np.zeros((H, W, 3), np.float32)
    for d, col, wid in ((d_pick, C(255, 70, 170), 6.5), (d_wave, C(60, 225, 255), 5.5), (d_smile, C(160, 90, 255), 5.5)):
        body = smooth(wid + 1.2, wid - 0.8, d)
        core = np.exp(-(d / (wid * 0.45)) ** 2)
        tubes += body[..., None] * (col * 0.85 + 0.15) + core[..., None] * (col * 0.4 + 0.6) * 0.9
        halo = gaussian_filter(body, 10) * 1.4 + gaussian_filter(body, 45) * 3.5 + gaussian_filter(body, 160) * 6
        light_on_wall += halo[..., None] * col
        # Each tube's light comes from where it is: shade the bricks by it.
        cyx = np.array([np.average(yy, weights=body + 1e-9), np.average(xx, weights=body + 1e-9)])
    # Bump lighting: faces turned towards the sign catch more of it.
    lx, ly = cx - xx, cy - yy
    ll = np.sqrt(lx**2 + ly**2) + 1
    facing = np.clip(1 + (gx * lx / ll + gy * ly / ll) * 14, 0.3, 1.8)
    wall = alb * (0.05 + light_on_wall * facing[..., None] * 0.55)
    img = wall + tubes
    finish(tonemap(img, 1.35), grain=0.02, name="neon")


# ---------------------------------------------------------------- 9 aurora
def aurora():
    rng = np.random.default_rng(99)
    img = ramp(V, [(0, (2, 3, 10)), (0.6, (5, 10, 22)), (0.85, (10, 18, 30)), (1, (6, 8, 14))])
    # Stars, a few with a little bloom.
    st = np.zeros((H, W), np.float32)
    n = 2600
    sx, sy = rng.integers(0, W, n), rng.integers(0, H, n)
    st[sy, sx] = rng.pareto(2.2, n).astype(np.float32) * 0.25
    stars = gaussian_filter(st, 0.7) * 4 + gaussian_filter(st, 3) * 3
    img += stars[..., None] * C(200, 215, 255)
    # Two curtains: a sharp lower hem, rays, fading upwards.
    aur = np.zeros((H, W, 3), np.float32)
    for k, (base, amp, gain) in enumerate(((0.52, 0.08, 1.0), (0.40, 0.06, 0.45))):
        hem = H * (base + amp * np.sin(U * 4.1 + k * 2) + 0.035 * np.sin(U * 11 + k))
        fold = noise1d(rng, W, 150)[None, :]
        hem = hem + (fold - 0.5) * 70
        up = (hem - yy) / H
        prof = smooth(-0.004, 0.012, up) * np.exp(-np.clip(up, 0, None) / 0.17)
        rays = (0.45 + 0.8 * noise1d(rng, W, 6)[None, :] ** 2) * (0.6 + 0.6 * noise1d(rng, W, 40)[None, :])
        bright = prof * rays * (0.4 + 0.9 * noise1d(rng, W, 500)[None, :]) * gain
        hue = np.clip(up / 0.28, 0, 1)
        col = ramp(hue, [(0, (90, 255, 150)), (0.35, (40, 220, 170)), (0.75, (90, 90, 230)), (1, (190, 70, 200))])
        aur += bright[..., None] * col
    aur = gaussian_filter(aur, (2.5, 0.6, 0))
    img += aur * 0.9 + gaussian_filter(aur, (40, 40, 0)) * 0.35
    # Mountain ridge on the horizon.
    ridge = H * (0.86 - 0.06 * noise1d(rng, W, 700) - 0.025 * noise1d(rng, W, 140) - 0.008 * noise1d(rng, W, 25))
    land = smooth(-1.5, 1.5, yy - ridge[None, :])
    glow = np.exp(-np.clip(ridge[None, :] - yy, 0, None) / 60) * (1 - land) * 0.08
    img += glow[..., None] * C(60, 200, 140)
    img = img * (1 - land[..., None]) + land[..., None] * C(3, 4, 7)
    finish(tonemap(img, 1.25), grain=0.028, ca=1.5, name="aurora")


# ---------------------------------------------------------------- 10 scope
def scope():
    img = ramp(V, [(0, (3, 8, 6)), (1, (2, 6, 5))])
    # Graticule: 10 x 8 divisions, minor ticks on the centre axes.
    x0, x1, y0, y1 = 0.08 * W, 0.92 * W, 0.12 * H, 0.88 * H
    dvx, dvy = (x1 - x0) / 10, (y1 - y0) / 8
    inside = (xx >= x0 - 1) & (xx <= x1 + 1) & (yy >= y0 - 1) & (yy <= y1 + 1)
    gxd = np.abs(((xx - x0 + dvx / 2) % dvx) - dvx / 2)
    gyd = np.abs(((yy - y0 + dvy / 2) % dvy) - dvy / 2)
    grid = (np.exp(-(gxd / 0.8) ** 2) + np.exp(-(gyd / 0.8) ** 2)) * inside
    cxm, cym = (x0 + x1) / 2, (y0 + y1) / 2
    tx = np.abs(((xx - x0 + dvx / 10) % (dvx / 5)) - dvx / 10)
    ty = np.abs(((yy - y0 + dvy / 10) % (dvy / 5)) - dvy / 10)
    ticks = ((np.exp(-(tx / 0.8) ** 2) * (np.abs(yy - cym) < 9)) + (np.exp(-(ty / 0.8) ** 2) * (np.abs(xx - cxm) < 9))) * inside
    img += (grid * 0.05 + ticks * 0.08)[..., None] * C(120, 220, 170)

    # A plucked string: a sharp attack, harmonics dying faster than the
    # fundamental. Earlier sweeps linger as phosphor persistence.
    def trace(jit):
        t = np.linspace(0, 1, 6000)
        att = 0.07
        tt = np.clip(t - att, 0, None)
        sig = np.zeros_like(t)
        for h, a in ((1, 1.0), (2, 0.5), (3, 0.33), (4, 0.2), (5, 0.12)):
            sig += a * np.sin(2 * np.pi * h * 7.3 * tt + jit * h) * np.exp(-tt * (1.4 + 2.2 * h))
        sig *= (t > att) * smooth(0, 0.004, tt) ** 0.5
        px = x0 + t * (x1 - x0)
        py = cym - sig * dvy * 1.55
        return curve_dist(dense(np.stack([px, py], 1), 0.35))

    phos = np.zeros((H, W), np.float32)
    for i, (jit, a) in enumerate(((0, 1.0), (0.18, 0.22), (-0.15, 0.13), (0.33, 0.07))):
        d = trace(jit)
        phos += (smooth(2.6, 0.6, d) * 1.2 + np.exp(-(d / 7) ** 2) * 0.25) * a
    bloom = gaussian_filter(phos, 5) * 1.6 + gaussian_filter(phos, 28) * 2.4 + gaussian_filter(phos, 120) * 3
    img += phos[..., None] * C(190, 255, 205) * 0.9 + bloom[..., None] * C(60, 255, 150) * 0.35
    # CRT glass: a broad diagonal reflection and strong corner falloff.
    refl = np.exp(-(((U - 0.25) + (V - 0.1) * 0.8) / 0.25) ** 2) * 0.025
    img += refl[..., None] * C(200, 220, 220)
    finish(tonemap(img, 1.4), grain=0.02, vig=0.7, name="scope")


for name in sys.argv[2:] or ["stage", "bokeh", "smoke", "tolex", "neon", "aurora", "scope"]:
    globals()[name]()
