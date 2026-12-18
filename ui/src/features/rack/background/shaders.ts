/**
 * The live backgrounds' fragment shaders (issue #92), GLSL ES 1.0 so they run
 * on WebGL 1 everywhere the web view does — WebView2, WKWebView, and
 * WebKitGTK even with its GPU compositing switched off.
 *
 * Every effect is one short full-screen pass, drawn at a fraction of the
 * screen's resolution and scaled up by the compositor (backgroundRenderer).
 * Behind dimmed cards, that softness reads as depth rather than blur, and the
 * pixel count is what keeps the cost negligible: a 640×360 pass is 230k
 * fragments, a few dozen ALU each.
 *
 * Inputs, shared by all of them:
 *   uRes      the pass's size in pixels
 *   uTime     seconds, wrapped hourly so mediump sin() stays accurate
 *   uLevel    output level, 0..1, smoothed like a meter
 *   uKick     onset envelope: jumps on a rise in level, decays in ~0.2 s
 *   uTravel   time integrated at a speed that follows the level
 *   uBA, uBB  the 32 bands folded into 8, low to high
 *   uSpec     32×1 texture: r = band level, g = its peak hold
 *   uAccent   the app's accent colour, brought to full brightness
 *   uHist     32×64 texture: r = band level, one row per frame, row 0 newest
 */

export const VERTEX = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

const HEAD = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uTime, uLevel, uKick, uTravel;
uniform vec4 uBA, uBB;
uniform vec3 uAccent;
uniform sampler2D uSpec, uHist;
float h1(float n) { return fract(sin(n) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(h1(i), h1(i + 1.), f); }
float bass() { return (uBA.x + uBA.y) * .5; }
float mids() { return (uBA.z + uBA.w) * .5; }
float highs() { return (uBB.x + uBB.y + uBB.z + uBB.w) * .25; }
float band8(float i) {
  return i < 1. ? uBA.x : i < 2. ? uBA.y : i < 3. ? uBA.z : i < 4. ? uBA.w
       : i < 5. ? uBB.x : i < 6. ? uBB.y : i < 7. ? uBB.z : uBB.w;
}
float spec(float x) { return texture2D(uSpec, vec2(x, .5)).r; }
/* A band level, age rows ago (0 = now, 1 = the oldest kept). */
float hist(float x, float age) { return texture2D(uHist, vec2(x, age * .984 + .008)).r; }
`;

const EFFECTS = {
  // A phosphor trace drawn from the spectrum itself — no waveform needs to
  // cross the bridge. Each band group is a partial at its own frequency.
  scope: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 col = uAccent * .012;
  vec2 cell = abs(fract(vec2(uv.x * 10., uv.y * 8.) + .5) - .5) * vec2(uRes.x / 10., uRes.y / 8.);
  col += uAccent * .025 * step(min(cell.x, cell.y), .6);
  float y = 0., dy = 0.;
  float amp = .13 * (.12 + uLevel);
  for (int k = 0; k < 8; k++) {
    float fk = float(k);
    float f = k == 0 ? 2. : k == 1 ? 3. : k == 2 ? 5. : k == 3 ? 7. : k == 4 ? 11. : k == 5 ? 13. : k == 6 ? 17. : 23.;
    float b = band8(fk) / (1. + fk * .35);
    float ph = uTime * (k < 4 ? (.7 + .3 * fk) : -(.9 + .2 * fk));
    float w = 6.2831 * f;
    y += b * sin(w * uv.x + ph);
    dy += b * w * cos(w * uv.x + ph);
  }
  float ypx = (uv.y - .5 - y * amp) * uRes.y;
  float slope = dy * amp * uRes.y / uRes.x;
  float d = abs(ypx) / sqrt(1. + slope * slope);
  float trace = exp(-d * d / 1.4) + .35 * exp(-d / 5.) + .12 * exp(-d / 22.);
  // The trace is the app's accent, whitening at its core like a real
  // phosphor driven hard.
  col += mix(uAccent, vec3(1.), .25 * exp(-d * d / .8)) * trace * (.35 + .9 * uLevel);
  col *= 1. - .6 * pow(length(uv - .5) * 1.3, 2.);
  gl_FragColor = vec4(col, 1.);
}`,

  // A graphic equalizer: 32 columns of LEDs with peak-hold caps, the unlit
  // segments faintly visible as they are on real hardware. The app's accent
  // at the foot of a column, cooling to grey towards the top.
  equalizer: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 col = uAccent * mix(.006, .014, uv.y);
  float margin = .07;
  float x = (uv.x - margin) / (1. - 2. * margin);
  float base = .14, top = .86;
  float y = (uv.y - base) / (top - base);
  if (x > 0. && x < 1. && y > -.35 && y < 1.) {
    float n = 32.;
    float i = floor(x * n);
    float fx = fract(x * n);
    vec4 s = texture2D(uSpec, vec2((i + .5) / n, .5));
    float segs = 22.;
    float column = smoothstep(.12, .2, fx) * smoothstep(.88, .8, fx);
    if (y >= 0.) {
      float seg = (floor(y * segs) + .5) / segs;
      float gap = smoothstep(.1, .22, fract(y * segs));
      vec3 led = mix(uAccent * .9, vec3(.62, .66, .68), smoothstep(.15, .95, seg));
      float lit = step(seg, s.r);
      col += led * column * gap * (lit * .95 + .05);
      float cap = smoothstep(1.4, .4, abs(y - s.g) * segs) * step(.03, s.g);
      col += vec3(.8, .83, .85) * column * cap * .8;
    } else {
      // A faint reflection on the floor below the meter.
      float ry = -y;
      float seg = (floor(ry * segs) + .5) / segs;
      float lit = step(seg, s.r) * (1. - ry / .35);
      col += uAccent * column * lit * .12;
    }
  }
  col *= 1. - .45 * pow(length(uv - .5) * 1.3, 2.);
  gl_FragColor = vec4(col, 1.);
}`,

  // The demoscene plasma: sines warped into sines, read as silk filaments.
  silk: `
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float t = uTime * .11;
  vec2 q = p * 1.25;
  for (int i = 1; i < 5; i++) {
    float fi = float(i);
    q += vec2(.55 / fi * sin(fi * q.y * 1.7 + t * 1.3 * fi + .3 * fi),
              .45 / fi * cos(fi * q.x * 1.9 - t * fi + 1.7)) * (.85 + .9 * bass());
  }
  float v = sin(q.x * 2.3 + q.y * 1.1 + t);
  float fil = min(.010 / abs(v), 1.6) * (.25 + 1.5 * mids() + .8 * uKick);
  vec3 pal = .5 + .5 * cos(6.2831 * (vec3(.58, .66, .80) + .16 * q.x + .10 * q.y + t * .35));
  vec3 col = pal * fil * (.35 + .9 * uLevel) + pal * .035;
  col *= 1. - .55 * dot(p, p);
  gl_FragColor = vec4(col, 1.);
}`,

  // A radial analyzer: the spectrum as bars around a ring, mirrored left and
  // right, lows at the top. The ring breathes with the attack of each note.
  halo: `
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float r = length(p), a = atan(p.x, p.y);
  float t = abs(a) / 3.14159;
  float n = 32.;
  float i = floor(t * n), f = fract(t * n);
  vec4 s = texture2D(uSpec, vec2((i + .5) / n, .5));
  float r0 = .19 + .012 * uKick;
  float len = .015 + .2 * s.r;
  float bar = smoothstep(.1, .24, f) * smoothstep(.9, .76, f);
  float inBar = step(r0, r) * step(r, r0 + len) * bar;
  float peak = smoothstep(.006, 0., abs(r - r0 - .015 - .2 * s.g)) * bar * step(.03, s.g);
  vec3 col = uAccent * .01;
  col += uAccent * inBar * mix(.3, 1., clamp((r - r0) / .2, 0., 1.));
  col += mix(uAccent, vec3(1.), .5) * peak * .7;
  col += uAccent * smoothstep(.004, 0., abs(r - r0 + .014)) * (.35 + .8 * uLevel);
  col += uAccent * .1 * exp(-abs(r - r0) * 9.) * (.2 + uLevel);
  col *= 1. - .5 * dot(p, p);
  gl_FragColor = vec4(col, 1.);
}`,

  // Ridgelines: the last two seconds of spectrum as stacked lines, newest in
  // front, each hiding the ones behind it — the pulsar plot off a famous
  // record sleeve, drawn from the guitar instead.
  ridges: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float x = (uv.x - .5) * uRes.x / uRes.y;
  vec3 bg = uAccent * .008;
  vec3 col = bg;
  float w = 1.3 / uRes.y;
  for (int j = 0; j < 28; j++) {
    float k = float(27 - j);
    float base = .08 + k * .023;
    float u = x / .42;
    float env = smoothstep(1., .1, abs(u));
    float v = hist(clamp(abs(u), 0., 1.) * .9 + .03, k / 28.);
    float y = base + env * (v * .14 + .003 + .006 * n1(x * 37. + k * 11.));
    float shade = 1. - k / 40.;
    col = uv.y < y ? bg : col;
    float line = smoothstep(w * 1.6, 0., abs(uv.y - y)) * step(abs(x), .62);
    col = mix(col, mix(uAccent, vec3(.92), .55) * shade, line);
  }
  gl_FragColor = vec4(col, 1.);
}`,

  // A spectrogram: frequency across, time falling down the screen, level as
  // colour — dark, through the accent, to white at the loudest.
  waterfall: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float v = hist(uv.x, 1. - uv.y);
  // Stretched: a played string sits most of the spectrum between 0.3 and
  // 0.8, which mapped straight across would be one wall of colour.
  float e = pow(clamp((v - .25) / .7, 0., 1.), 1.6);
  vec3 col = uAccent * .006;
  col += uAccent * smoothstep(0., .55, e) * .9;
  col += vec3(1.) * smoothstep(.55, 1., e) * .55;
  float grid = step(fract(uv.x * 8.), .048) + step(fract(uv.y * 6.), .036);
  col += uAccent * .04 * min(grid, 1.);
  col *= .55 + .45 * smoothstep(0., .25, uv.y);
  gl_FragColor = vec4(col, 1.);
}`,

  // The demoscene starfield: layers of stars rushing out of the centre at a
  // speed that follows the playing, stretching into streaks on a hard attack.
  starfield: `
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  vec3 col = vec3(.004, .005, .01);
  vec2 radial = normalize(p + 1e-4);
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float depth = fract(fi / 6. + uTravel * .18);
    float scale = mix(22., .6, depth);
    float fade = smoothstep(0., .25, depth) * smoothstep(1., .85, depth);
    vec2 q = p * scale + vec2(fi * 17.3, fi * 9.1);
    vec2 id = floor(q);
    vec2 g = fract(q) - .5;
    vec2 off = vec2(h1(dot(id, vec2(12.9, 78.2)) + fi), h1(dot(id, vec2(39.3, 11.7)) + fi)) - .5;
    vec2 d = g - off * .7;
    float along = dot(d, radial), across = dot(d, vec2(-radial.y, radial.x));
    float stretch = 1. + 9. * uKick * depth;
    // Distance in screen pixels, so a star is a point of light whatever its
    // layer's scale, growing a little as it comes near.
    float px = length(vec2(along / stretch, across)) / scale * uRes.y * mix(1.4, .45, depth);
    float tint = h1(dot(id, vec2(7.1, 3.3)));
    // One cell in four holds a star; the rest are the dark between them.
    float star = 1.4 * exp(-px * px * .7) * step(.75, h1(dot(id, vec2(3.7, 91.1)) + fi * 3.));
    col += mix(vec3(.85, .9, 1.), uAccent, step(.7, tint)) * star * fade * (.55 + .8 * uLevel);
  }
  col += uAccent * .06 * exp(-length(p) * 5.) * bass();
  gl_FragColor = vec4(col, 1.);
}`,

  // A lava lamp: metaballs drifting slowly, each swelling with its own part
  // of the spectrum.
  lava: `
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float f = 0.;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    vec2 c = vec2(sin(uTime * (.09 + .025 * fi) + fi * 1.7) * .68,
                  sin(uTime * (.06 + .02 * fi) + fi * 2.9) * .34);
    float r = .095 + .085 * band8(fi) + .015 * uKick;
    vec2 d = p - c;
    f += r * r / (dot(d, d) + 1e-4);
  }
  float body = smoothstep(.95, 1.05, f);
  float rim = smoothstep(.8, 1., f) * (1. - body);
  vec3 col = uAccent * .012;
  // Wax lit from inside: darker at the skin, brighter where blobs are thick.
  col += uAccent * body * mix(.22, .7, smoothstep(1., 4., f));
  col = mix(col, vec3(1.), body * .2 * smoothstep(3., 6., f));
  col += uAccent * rim * .25;
  gl_FragColor = vec4(col, 1.);
}`,
} as const;

export type EffectName = keyof typeof EFFECTS;

export function effectSource(name: EffectName): string {
  return HEAD + EFFECTS[name];
}

/** Whether an effect draws the spectrum's recent past, so the renderer
    uploads the history texture only for the ones that read it. */
export function effectUsesHistory(name: EffectName): boolean {
  return EFFECTS[name].includes('hist(');
}

/**
 * The last pass: the source (an effect's frame, or a picture) through one of
 * the retro filters. Runs at the source's own resolution, so a filter costs a
 * few texture reads per low-resolution pixel — the scanlines, which need the
 * screen's resolution, are a static CSS layer over the canvas instead.
 *
 *   0 none   1 CRT   2 green screen   3 amber screen   4 VHS   5 pixel
 *   6 dither   7 halftone   8 duotone   9 old film
 */
export const FILTER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uSrc;
uniform vec2 uRes, uSrcOffset, uSrcScale;
uniform float uFilter, uTime;
uniform vec3 uAccent;
// Colorize: a hue in 0..1, or negative for off.
uniform float uColorize;
// Light theme, for a live effect: its lightness turned over onto uPaper.
uniform float uLight;
uniform vec3 uPaper;
float h1(float n) { return fract(sin(n) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float luma(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
// An ordered-dither threshold, 0..1, from a 4x4 Bayer matrix built from 2x2s.
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2. + a.y * a.y * .75); }
float bayer4(vec2 a) { return bayer2(.5 * a) * .25 + bayer2(a); }
// One hue at the pixel's own lightness: what the CSS color blend does to a
// plain picture, done here because a web view may not blend over a canvas.
vec3 colorize(vec3 c, float hue) {
  float l = luma(c);
  vec3 k = clamp(abs(mod(hue * 6. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.);
  return clamp(l + .8 * (k - .5) * (1. - abs(2. * l - 1.)), 0., 1.);
}
vec3 src(vec2 uv) { return texture2D(uSrc, uSrcOffset + clamp(uv, 0., 1.) * uSrcScale).rgb; }
vec2 barrel(vec2 uv, float k) { vec2 c = uv - .5; return .5 + c * (1. + k * dot(c, c)); }
float bezel(vec2 uv) {
  vec2 e = smoothstep(0., .012, uv) * smoothstep(1., .988, uv);
  return e.x * e.y;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c;
  if (uFilter < .5) {
    c = src(uv);
  } else if (uFilter < 1.5) {
    vec2 b = barrel(uv, .09);
    float off = .0016;
    c = vec3(src(b + vec2(off, 0.)).r, src(b).g, src(b - vec2(off, 0.)).b);
    c *= bezel(b) * (1. - 1.1 * dot(b - .5, b - .5));
    c = c * 1.12 + .012;
  } else if (uFilter < 3.5) {
    vec2 b = barrel(uv, .07);
    float l = dot(src(b), vec3(.3, .59, .11));
    vec3 tint = uFilter < 2.5 ? vec3(.3, 1., .5) : vec3(1., .63, .2);
    c = tint * (pow(l, .8) * 1.3 + .02);
    c *= bezel(b) * (1. - 1.1 * dot(b - .5, b - .5));
  } else if (uFilter < 4.5) {
    float line = floor(uv.y * uRes.y);
    float t = floor(uTime * 24.);
    vec2 u2 = uv + vec2((h1(line * .37 + t) - .5) * .0025, 0.);
    float tear = smoothstep(.02, 0., abs(fract(uv.y - uTime * .07) - .5) - .47);
    u2.x += tear * .012;
    float off = .0045;
    c = vec3(src(u2 + vec2(off, 0.)).r, src(u2).g, src(u2 - vec2(off * .5, 0.)).b);
    c = mix(c, vec3(dot(c, vec3(.333))), .3) * vec3(1.06, .97, 1.04);
    c += (h1(line * 7.13 + uv.x * 311. + t) - .5) * .05 + tear * .06;
  } else if (uFilter < 5.5) {
    vec2 grid = vec2(192., 108.);
    vec2 cell = (floor(uv * grid) + .5) / grid;
    c = src(cell);
    vec2 q = mod(floor(uv * grid), 4.);
    float bayer = mod(q.x * 2. + q.y * 3. + q.x * q.y, 4.) / 4. - .375;
    c = floor(c * 5. + bayer + .5) / 5.;
  } else if (uFilter < 6.5) {
    // 1-bit: ink and paper only, the grey levels carried by the dither
    // pattern, on a fixed grid whatever the canvas size.
    vec2 grid = vec2(480., 270.);
    vec2 p = floor(uv * grid);
    float l = smoothstep(.02, .6, luma(src((p + .5) / grid)));
    // The threshold never reaches zero, so a dark ground stays ink.
    c = l > bayer4(p) * .92 + .06 ? vec3(.86, .85, .8) : vec3(.04, .04, .05);
  } else if (uFilter < 7.5) {
    // Print dots on a 45-degree screen, each as large as its patch is bright
    // and in its patch's colour.
    float aspect = uRes.x / uRes.y;
    vec2 q = vec2(uv.x * aspect, uv.y) * 90.;
    vec2 r = mat2(.7071, -.7071, .7071, .7071) * q;
    vec2 cr = floor(r) + .5;
    vec2 cq = mat2(.7071, .7071, -.7071, .7071) * cr / 90.;
    vec3 s = src(vec2(cq.x / aspect, cq.y));
    float rad = sqrt(min(luma(s) * 1.8, 1.)) * .62;
    float d = length(fract(r) - .5);
    float aa = 90. * 1.5 / uRes.y;
    c = mix(vec3(.02), s * 1.35 + .04, smoothstep(rad + aa, rad - aa, d));
  } else if (uFilter < 8.5) {
    // Two inks: a deep shadow and the app's accent, white only at the top.
    float l = smoothstep(.02, .55, luma(src(uv)));
    c = mix(vec3(.03, .02, .07), uAccent, l);
    c = mix(c, vec3(1.), smoothstep(.82, 1., l) * .35);
  } else {
    // Old film: sepia, gate weave, flicker, grain and the odd scratch.
    float t = floor(uTime * 18.);
    vec2 u2 = uv + vec2((h1(t * 1.7) - .5) * .0015, (h1(t) - .5) * .003);
    vec3 s = src(u2);
    c = mix(s, vec3(1.07, .9, .7) * luma(s), .85) * 1.3;
    c *= .93 + .07 * h1(t * 1.3);
    c += (h2(gl_FragCoord.xy + t * 17.) - .5) * .1;
    float sx = h1(t * .71);
    c = mix(c, vec3(.9, .85, .74), step(.55, h1(t * 3.1)) * smoothstep(.0018, 0., abs(uv.x - sx)) * .55);
    c *= 1. - 1.4 * dot(uv - .5, uv - .5);
  }
  if (uColorize >= 0.) c = colorize(c, uColorize);
  if (uLight > .5) {
    // Lightness inverted, hue and saturation kept: the dark ground becomes the
    // page and a bright line a coloured one, like ink on paper.
    float hi = max(c.r, max(c.g, c.b));
    float lo = min(c.r, min(c.g, c.b));
    // The curve deepens what was faint glow, so a thin line still reads.
    c = pow(clamp(c + 1. - hi - lo, 0., 1.), vec3(1.7)) * uPaper;
  }
  gl_FragColor = vec4(c, 1.);
}`;

export const FILTER_INDEX = {
  none: 0,
  crt: 1,
  green: 2,
  amber: 3,
  vhs: 4,
  pixel: 5,
  dither: 6,
  halftone: 7,
  duotone: 8,
  film: 9,
} as const;

/**
 * One direction of a Gaussian blur, run twice (across, then down) after the
 * filter — the setting's blur done here rather than by a CSS filter on the
 * canvas, which made the compositor blur the whole workspace on every frame.
 * The taps sit half a sigma apart over three sigmas either side, so their
 * weights are constants; the renderer keeps sigma at two texels or less by
 * drawing at a lower resolution when the blur is wide, so the taps are never
 * more than a texel apart and the effect's finest detail cannot alias.
 */
export const BLUR = `
precision mediump float;
uniform sampler2D uSrc;
uniform vec2 uRes, uStep;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = vec3(0.);
  float total = 0.;
  for (int i = -6; i <= 6; i++) {
    float w = exp(-.125 * float(i * i));
    c += texture2D(uSrc, uv + uStep * float(i)).rgb * w;
    total += w;
  }
  gl_FragColor = vec4(c / total, 1.);
}
`;
