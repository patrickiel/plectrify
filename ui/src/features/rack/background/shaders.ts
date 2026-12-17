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
uniform sampler2D uSpec;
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
`;

const EFFECTS = {
  // A phosphor trace drawn from the spectrum itself — no waveform needs to
  // cross the bridge. Each band group is a partial at its own frequency.
  scope: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 col = vec3(.004, .016, .012);
  vec2 cell = abs(fract(vec2(uv.x * 10., uv.y * 8.) + .5) - .5) * vec2(uRes.x / 10., uRes.y / 8.);
  col += vec3(.1, .3, .2) * .07 * step(min(cell.x, cell.y), .6);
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
  col += vec3(.45, 1., .65) * trace * (.35 + .9 * uLevel);
  col *= 1. - .6 * pow(length(uv - .5) * 1.3, 2.);
  gl_FragColor = vec4(col, 1.);
}`,

  // A graphic equalizer: 32 columns of LEDs with peak-hold caps, the unlit
  // segments faintly visible as they are on real hardware.
  equalizer: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 col = mix(vec3(.006, .008, .016), vec3(.012, .01, .024), uv.y);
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
      vec3 led = mix(vec3(.1, .8, 1.), vec3(.55, .35, 1.), smoothstep(.2, .7, seg));
      led = mix(led, vec3(1., .3, .55), smoothstep(.75, .95, seg));
      float lit = step(seg, s.r);
      col += led * column * gap * (lit * .95 + .05);
      float cap = smoothstep(1.4, .4, abs(y - s.g) * segs) * step(.03, s.g);
      col += led * column * cap * .85;
    } else {
      // A faint reflection on the floor below the meter.
      float ry = -y;
      float seg = (floor(ry * segs) + .5) / segs;
      float lit = step(seg, s.r) * (1. - ry / .35);
      col += vec3(.1, .6, .9) * column * lit * .12;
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

  // The demoscene tunnel: depth as 1/r, angle as the other axis. The spectrum
  // wraps around it, so each band lights its own slice of every ring.
  tunnel: `
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  p += .03 * vec2(sin(uTime * .31), cos(uTime * .23));
  float r = length(p), a = atan(p.y, p.x);
  float z = .32 / max(r, .001) + uTravel;
  float seg = a / 6.2831 + .5;
  float b = spec(abs(seg * 2. - 1.));
  float ring = pow(1. - abs(fract(z * 1.2) * 2. - 1.), 14.);
  float spoke = pow(1. - abs(fract(seg * 24. + z * .04) * 2. - 1.), 22.);
  float fade = smoothstep(.03, .45, r);
  vec3 c1 = mix(vec3(.12, .5, 1.), vec3(1., .28, .75), .5 + .5 * sin(z * .35));
  vec3 col = c1 * ring * (.25 + 1.6 * b + 1.2 * uKick) * fade;
  col += vec3(.45, .3, 1.) * spoke * .18 * fade * (.3 + b);
  col += c1 * .03 * fade;
  col *= 1. - .35 * dot(p, p);
  gl_FragColor = vec4(col, 1.);
}`,

  // Milkdrop's core trick: last frame, zoomed and turned, decaying under a new
  // shape. uPrev is the previous frame (backgroundRenderer ping-pongs).
  echo: `
uniform sampler2D uPrev;
void main() {
  float asp = uRes.x / uRes.y;
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 c = uv - .5; c.x *= asp;
  float ang = .004 + .012 * mids();
  mat2 R = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  vec2 c2 = R * c * (.982 - .025 * bass());
  c2 += .0035 * vec2(sin(c.y * 7. + uTime * .8), cos(c.x * 6. - uTime * .9));
  vec3 prev = texture2D(uPrev, vec2(c2.x / asp, c2.y) + .5).rgb;
  prev = max(prev * .952 - 1.5 / 255., 0.);
  float r = length(c), a = atan(c.y, c.x);
  float rr = .2 + .07 * uLevel
    + .035 * uBA.x * sin(3. * a + uTime * .7) + .03 * uBA.z * sin(5. * a - uTime)
    + .025 * uBB.x * sin(8. * a + uTime * 1.3) + .02 * uBB.z * sin(13. * a - uTime * 1.7);
  float line = smoothstep(.0065, .0, abs(r - rr));
  vec3 hue = .5 + .5 * cos(6.2831 * (vec3(0., .33, .67) + uTime * .025 + .08 * sin(a)));
  gl_FragColor = vec4(prev + hue * line * (.08 + 1.1 * uLevel + .6 * uKick), 1.);
}`,

  // Curtains: a sharp hem, vertical rays, fading upwards — one curtain per
  // band group, each rising with its own part of the spectrum.
  aurora: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = uv; p.x *= uRes.x / uRes.y;
  vec3 col = mix(vec3(.004, .008, .02), vec3(.015, .03, .05), 1. - uv.y);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float b = i == 0 ? bass() : i == 1 ? mids() : highs();
    float hem = .34 + .13 * fi + .07 * sin(p.x * 1.3 + uTime * .06 + fi * 2.) + .03 * sin(p.x * 3.7 - uTime * .1 + fi);
    float up = uv.y - hem;
    float prof = smoothstep(-.004, .012, up) * exp(-max(up, 0.) / (.1 + .12 * b));
    float rays = (.35 + .9 * pow(n1(p.x * 55. + fi * 13. + uTime * .2), 2.)) * (.55 + .6 * n1(p.x * 7. - uTime * .05 + fi * 5.));
    vec3 tint = i == 2 ? mix(vec3(.3, .8, 1.), vec3(.9, .35, .8), clamp(up / .3, 0., 1.))
                       : mix(vec3(.3, 1., .55), vec3(.6, .3, .95), clamp(up / .3, 0., 1.));
    col += tint * prof * rays * (.12 + 1.2 * b) * (1. - .25 * fi);
  }
  gl_FragColor = vec4(col, 1.);
}`,
} as const;

export type EffectName = keyof typeof EFFECTS;

export function effectSource(name: EffectName): string {
  return HEAD + EFFECTS[name];
}

/**
 * The last pass: the source (an effect's frame, or a picture) through one of
 * the retro filters. Runs at the source's own resolution, so a filter costs a
 * few texture reads per low-resolution pixel — the scanlines, which need the
 * screen's resolution, are a static CSS layer over the canvas instead.
 *
 *   0 none   1 CRT   2 green screen   3 amber screen   4 VHS   5 pixel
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
float h1(float n) { return fract(sin(n) * 43758.5453); }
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
  } else {
    vec2 grid = vec2(192., 108.);
    vec2 cell = (floor(uv * grid) + .5) / grid;
    c = src(cell);
    vec2 q = mod(floor(uv * grid), 4.);
    float bayer = mod(q.x * 2. + q.y * 3. + q.x * q.y, 4.) / 4. - .375;
    c = floor(c * 5. + bayer + .5) / 5.;
  }
  gl_FragColor = vec4(c, 1.);
}`;

export const FILTER_INDEX = { none: 0, crt: 1, green: 2, amber: 3, vhs: 4, pixel: 5 } as const;
