import type {
  BackgroundFilter,
  LiveEffect,
  SpectrumFrame,
} from '../../../lib/engine/rackBackground';
import { SPECTRUM_BANDS } from '../../../lib/engine/rackBackground';
import { BLUR, FILTER, FILTER_INDEX, VERTEX, effectSource, effectUsesHistory } from './shaders';

/**
 * Draws the rack's live backgrounds, and the built-in or own pictures when a
 * filter is on (issue #92). One WebGL 1 context, one full-screen triangle, and
 * two short passes: the effect into a small framebuffer, then the filter from
 * it onto the canvas.
 *
 * What keeps it cheap, which was the whole brief:
 *
 * - **Low resolution.** A live effect is drawn at about a quarter of the
 *   screen's pixels, capped at 640 wide, and the compositor scales the canvas
 *   up. Behind dimmed cards the softness reads as depth.
 * - **Blur in the same context.** Two short passes at that resolution, and a
 *   wide blur lowers it further. A CSS blur on the canvas instead made the
 *   compositor blur the whole workspace, at full resolution, every frame.
 * - **30 frames a second at most, 12 in silence.** A rig nobody is playing
 *   needs no more than a slow drift, and the step down is the larger saving,
 *   since a rig is quiet for most of the time it is open.
 * - **A picture is drawn once.** Only when a filter is on, and only again on a
 *   resize or a change: a still image never re-renders per frame.
 * - **Nothing while paused** (standby, a hidden window — where the browser
 *   stops animation frames anyway), and one still frame when the system asks
 *   for reduced motion.
 *
 * The spectrum arrives at the engine's rate (~30 Hz) and is smoothed here per
 * frame with a meter's ballistics — fast attack, slow release — so the motion
 * is fluid whatever the push rate.
 */
export type RendererSource = { kind: 'live'; effect: LiveEffect } | { kind: 'image'; src: string };

/** Rows of spectrum history kept for the effects that draw the recent past
    (ridges, waterfall): one row per drawn frame, newest first — about two
    seconds at 30 fps, 8 KB, uploaded each frame only for those effects. */
const HISTORY_ROWS = 64;
const LIVE_MAX_WIDTH = 640;
const LIVE_SCALE = 0.25;
const IMAGE_MAX_WIDTH = 2560;
/** The widest blur, in canvas texels, drawn at full resolution. A wider one
    lowers the resolution instead: the detail it would keep is blurred away,
    and the blur's taps stay close enough to sample smoothly. */
const BLUR_MAX_SIGMA = 2;
const ACTIVE_FRAME_MS = 1000 / 30;
const QUIET_FRAME_MS = 1000 / 12;
/** How long the level must sit under the quiet floor before the frame rate
    steps down. */
const QUIET_AFTER_MS = 1500;
const QUIET_LEVEL = 0.02;
/** A stream that stops (the engine paused, a page in a DAW without a view)
    must not freeze the picture mid-strum: targets fall to zero after this. */
const STALE_SPECTRUM_MS = 250;

interface Program {
  program: WebGLProgram;
  uniform: (name: string) => WebGLUniformLocation | null;
}

export class BackgroundRenderer {
  private gl: WebGLRenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private programs = new Map<string, Program>();
  private filterProgram!: Program;
  private blurProgram!: Program;
  /** The blur's standard deviation in CSS pixels, as CSS `blur()` takes it. */
  private blur = 0;
  private buffer!: WebGLBuffer;
  private frames: { fbo: WebGLFramebuffer; tex: WebGLTexture }[] = [];
  private ping = 0;
  private specTex!: WebGLTexture;
  private histTex!: WebGLTexture;
  private histBytes = new Uint8Array(SPECTRUM_BANDS * HISTORY_ROWS * 4);
  private imageTex: WebGLTexture | null = null;
  private imageSize = { width: 1, height: 1 };

  private source: RendererSource | null = null;
  private filter: BackgroundFilter = 'none';
  private accent: [number, number, number] = [0, 1, 0.8];
  private paused = false;
  /** Colorize hue in degrees, or null. */
  private hue: number | null = null;
  /** Light theme: a live effect is drawn light, onto the page colour. */
  private light = false;
  private paper: [number, number, number] = [1, 1, 1];
  private lost = false;
  private readonly reducedMotion: boolean;
  private css = { width: 0, height: 0, dpr: 1 };

  private target = new Float32Array(SPECTRUM_BANDS);
  private targetLevel = 0;
  private lastPush = 0;
  private bands = new Float32Array(SPECTRUM_BANDS);
  private peaks = new Float32Array(SPECTRUM_BANDS);
  private level = 0;
  private kick = 0;
  private travel = 0;
  private specBytes = new Uint8Array(SPECTRUM_BANDS * 4);

  private raf = 0;
  private lastTick = 0;
  private lastDraw = 0;
  private loudAt = 0;
  private imageToken = 0;

  /** Null when the web view offers no WebGL at all; the caller then draws a
      picture through CSS and a live effect not at all. */
  static create(canvas: HTMLCanvasElement): BackgroundRenderer | null {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });
    if (!gl) return null;
    try {
      return new BackgroundRenderer(canvas, gl);
    } catch (error: unknown) {
      console.error('The rack background could not start', error);
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGLRenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.init();
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    // A picture still decoding must not land on the lost context below and
    // report itself as failed to a page that has moved on.
    this.imageToken++;
    this.onImageFailed = undefined;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    // Hand the context back now rather than when the canvas is collected: a
    // page that switches backgrounds back and forth would otherwise pile up
    // contexts until the browser starts dropping the oldest.
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  setSource(source: RendererSource): void {
    this.source = source;
    this.imageToken++;
    if (source.kind === 'image') this.loadImage(source.src, this.imageToken);
    this.resizeCanvas();
    this.restart();
  }

  setFilter(filter: BackgroundFilter): void {
    if (filter === this.filter) return;
    this.filter = filter;
    this.restart();
  }

  /** The app's accent, which the scope draws its trace in. Any CSS colour;
      brought to full brightness, so the light theme's darker accent keeps its
      hue and still glows on the effect's dark ground. */
  setAccent(rgb: [number, number, number]): void {
    const peak = Math.max(...rgb, 1e-3);
    const next = rgb.map((c) => c / peak) as [number, number, number];
    if (next.every((c, i) => Math.abs(c - this.accent[i]) < 1e-3)) return;
    this.accent = next;
    this.restart();
  }

  setLight(light: boolean, paper: [number, number, number]): void {
    if (light === this.light && paper.every((c, i) => Math.abs(c - this.paper[i]) < 1e-3)) return;
    this.light = light;
    this.paper = paper;
    this.restart();
  }

  setHue(hue: number | null): void {
    if (hue === this.hue) return;
    this.hue = hue;
    this.restart();
  }

  setBlur(blur: number): void {
    if (blur === this.blur) return;
    this.blur = blur;
    this.resizeCanvas();
    this.restart();
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    this.restart();
  }

  resize(width: number, height: number, dpr: number): void {
    if (width === this.css.width && height === this.css.height && dpr === this.css.dpr) return;
    this.css = { width, height, dpr };
    this.resizeCanvas();
    this.restart();
  }

  pushSpectrum(frame: SpectrumFrame): void {
    for (let i = 0; i < SPECTRUM_BANDS; i++) this.target[i] = (frame.bands[i] ?? 0) / 255;
    this.targetLevel = frame.level / 255;
    this.lastPush = performance.now();
  }

  // --- Scheduling ------------------------------------------------------------

  private restart(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.lost || !this.source || this.css.width === 0) return;
    // A picture, a paused rig and reduced motion each want exactly one frame.
    if (this.source.kind === 'image' || this.paused || this.reducedMotion) {
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.drawFrame(performance.now());
      });
      return;
    }
    this.lastTick = performance.now();
    this.loudAt = this.lastTick;
    this.raf = requestAnimationFrame(this.loop);
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    if (this.level > QUIET_LEVEL || this.targetLevel > QUIET_LEVEL) this.loudAt = now;
    const interval = now - this.loudAt > QUIET_AFTER_MS ? QUIET_FRAME_MS : ACTIVE_FRAME_MS;
    // A couple of milliseconds of slack, or a 60 Hz display would skip every
    // other 30 Hz frame it was a hair early for.
    if (now - this.lastDraw < interval - 2) return;
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.lastDraw = now;
    this.ballistics(dt, now);
    this.drawFrame(now);
  };

  private ballistics(dt: number, now: number): void {
    if (now - this.lastPush > STALE_SPECTRUM_MS) {
      this.target.fill(0);
      this.targetLevel = 0;
    }
    const attack = 1 - Math.exp(-dt / 0.03);
    const release = 1 - Math.exp(-dt / 0.35);
    for (let i = 0; i < SPECTRUM_BANDS; i++) {
      const t = this.target[i];
      this.bands[i] += (t - this.bands[i]) * (t > this.bands[i] ? attack : release);
      this.peaks[i] = Math.max(this.peaks[i] - dt * 0.45, this.bands[i]);
    }
    const previous = this.level;
    const t = this.targetLevel;
    this.level += (t - this.level) * (t > this.level ? attack : release);
    this.kick = Math.max(
      this.kick * Math.exp(-dt / 0.18),
      Math.min(1, Math.max(0, (this.level - previous) * 12)),
    );
    this.travel += dt * (0.12 + 0.9 * this.level);
  }

  // --- Drawing ---------------------------------------------------------------

  private drawFrame(now: number): void {
    const gl = this.gl;
    if (this.lost || !this.source || gl.isContextLost()) return;
    const time = (now / 1000) % 3600;
    const filter = FILTER_INDEX[this.filter];

    if (this.source.kind === 'live') {
      const effect = this.source.effect;
      const program = this.programFor(effect);
      const target = this.frames[this.ping ^ 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(program.program);
      this.uploadSpectrum(effectUsesHistory(effect));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.specTex);
      gl.uniform1i(program.uniform('uSpec'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.histTex);
      gl.uniform1i(program.uniform('uHist'), 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform2f(program.uniform('uRes'), this.canvas.width, this.canvas.height);
      gl.uniform1f(program.uniform('uTime'), time);
      gl.uniform1f(program.uniform('uLevel'), this.level);
      gl.uniform1f(program.uniform('uKick'), this.kick);
      gl.uniform1f(program.uniform('uTravel'), this.travel);
      gl.uniform3f(program.uniform('uAccent'), ...this.accent);
      const fold = (from: number) => {
        let sum = 0;
        for (let i = from; i < from + 4; i++) sum += this.bands[i];
        return sum / 4;
      };
      gl.uniform4f(program.uniform('uBA'), fold(0), fold(4), fold(8), fold(12));
      gl.uniform4f(program.uniform('uBB'), fold(16), fold(20), fold(24), fold(28));
      this.drawTriangle();
      this.ping ^= 1;
      this.finish(this.frames[this.ping].tex, [0, 0], [1, 1], filter, time);
      return;
    }

    if (!this.imageTex) return;
    // Cover: crop the picture to the canvas's aspect ratio, centred.
    const canvasAspect = this.canvas.width / this.canvas.height;
    const imageAspect = this.imageSize.width / this.imageSize.height;
    const scale: [number, number] =
      imageAspect > canvasAspect
        ? [canvasAspect / imageAspect, 1]
        : [1, imageAspect / canvasAspect];
    this.finish(this.imageTex, [(1 - scale[0]) / 2, (1 - scale[1]) / 2], scale, filter, 0);
  }

  /** The filter, then the blur if there is one, onto the canvas. Blurred, the
      filter draws into a frame and the blur's two passes trade it between the
      pair — free by now, since nothing reads the effect's frame after the
      filter has. */
  private finish(
    texture: WebGLTexture,
    offset: [number, number],
    scale: [number, number],
    filter: number,
    time: number,
  ): void {
    const sigma = (this.blur * this.canvas.width) / Math.max(1, this.css.width);
    if (sigma < 0.25) {
      this.filterPass(texture, offset, scale, filter, time, null);
      return;
    }
    const [a, b] = texture === this.frames[0].tex ? this.frames : [this.frames[1], this.frames[0]];
    this.filterPass(texture, offset, scale, filter, time, b.fbo);
    this.blurPass(b.tex, [sigma / 2 / this.canvas.width, 0], a.fbo);
    this.blurPass(a.tex, [0, sigma / 2 / this.canvas.height], null);
  }

  private blurPass(
    texture: WebGLTexture,
    step: [number, number],
    target: WebGLFramebuffer | null,
  ): void {
    const gl = this.gl;
    const program = this.blurProgram;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(program.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.uniform('uSrc'), 0);
    gl.uniform2f(program.uniform('uRes'), this.canvas.width, this.canvas.height);
    gl.uniform2f(program.uniform('uStep'), step[0], step[1]);
    this.drawTriangle();
  }

  private filterPass(
    texture: WebGLTexture,
    offset: [number, number],
    scale: [number, number],
    filter: number,
    time: number,
    target: WebGLFramebuffer | null,
  ): void {
    const gl = this.gl;
    const program = this.filterProgram;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(program.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.uniform('uSrc'), 0);
    gl.uniform2f(program.uniform('uRes'), this.canvas.width, this.canvas.height);
    gl.uniform2f(program.uniform('uSrcOffset'), offset[0], offset[1]);
    gl.uniform2f(program.uniform('uSrcScale'), scale[0], scale[1]);
    gl.uniform1f(program.uniform('uFilter'), filter);
    gl.uniform1f(program.uniform('uTime'), time);
    gl.uniform3f(program.uniform('uAccent'), ...this.accent);
    gl.uniform1f(program.uniform('uColorize'), this.hue === null ? -1 : this.hue / 360);
    // Pictures are photographs and keep their own light.
    gl.uniform1f(program.uniform('uLight'), this.light && this.source?.kind === 'live' ? 1 : 0);
    gl.uniform3f(program.uniform('uPaper'), ...this.paper);
    this.drawTriangle();
  }

  private drawTriangle(): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private uploadSpectrum(withHistory: boolean): void {
    const gl = this.gl;
    for (let i = 0; i < SPECTRUM_BANDS; i++) {
      this.specBytes[i * 4] = Math.round(this.bands[i] * 255);
      this.specBytes[i * 4 + 1] = Math.round(this.peaks[i] * 255);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.specTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      SPECTRUM_BANDS,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.specBytes,
    );
    // The history scrolls by one row: everything moves one row older and the
    // current bands become row 0.
    const row = SPECTRUM_BANDS * 4;
    this.histBytes.copyWithin(row, 0, this.histBytes.length - row);
    for (let i = 0; i < SPECTRUM_BANDS; i++) this.histBytes[i * 4] = this.specBytes[i * 4];
    // Kept current either way, so switching to an effect that reads it
    // starts from the real past; only the upload is skipped.
    if (!withHistory) return;
    gl.bindTexture(gl.TEXTURE_2D, this.histTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      SPECTRUM_BANDS,
      HISTORY_ROWS,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.histBytes,
    );
  }

  // --- Resources -------------------------------------------------------------

  private init(): void {
    const gl = this.gl;
    this.programs.clear();
    this.filterProgram = this.compile(FILTER);
    this.blurProgram = this.compile(BLUR);
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error('no buffer');
    this.buffer = buffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.specTex = this.texture(SPECTRUM_BANDS, 1, gl.NEAREST);
    this.histTex = this.texture(SPECTRUM_BANDS, HISTORY_ROWS, gl.LINEAR);
    this.frames = [];
    this.imageTex = null;
    this.resizeCanvas();
    if (this.source?.kind === 'image') this.loadImage(this.source.src, ++this.imageToken);
  }

  private programFor(effect: LiveEffect): Program {
    let program = this.programs.get(effect);
    if (!program) {
      program = this.compile(effectSource(effect));
      this.programs.set(effect, program);
    }
    return program;
  }

  private compile(fragment: string): Program {
    const gl = this.gl;
    const program = gl.createProgram();
    if (!program) throw new Error('no program');
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('no shader');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(gl.getShaderInfoLog(shader) ?? 'shader failed to compile');
      }
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    const locations = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      uniform: (name) => {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
        return locations.get(name) ?? null;
      },
    };
  }

  private texture(width: number, height: number, filter: number): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture) throw new Error('no texture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private resizeCanvas(): void {
    const { width, height, dpr } = this.css;
    if (width === 0 || height === 0) return;
    const pixels = width * dpr;
    let target =
      this.source?.kind === 'image'
        ? Math.min(IMAGE_MAX_WIDTH, pixels)
        : Math.max(160, Math.min(LIVE_MAX_WIDTH, pixels * LIVE_SCALE));
    const sigma = (this.blur * target) / width;
    if (sigma > BLUR_MAX_SIGMA) target = Math.max(32, (target * BLUR_MAX_SIGMA) / sigma);
    const w = Math.max(1, Math.round(target));
    const h = Math.max(1, Math.round((target * height) / width));
    if (w === this.canvas.width && h === this.canvas.height && this.frames.length > 0) return;
    this.canvas.width = w;
    this.canvas.height = h;
    const gl = this.gl;
    for (const frame of this.frames) {
      gl.deleteFramebuffer(frame.fbo);
      gl.deleteTexture(frame.tex);
    }
    this.frames = [0, 1].map(() => {
      const tex = this.texture(w, h, gl.LINEAR);
      const fbo = gl.createFramebuffer();
      if (!fbo) throw new Error('no framebuffer');
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { fbo, tex };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private loadImage(src: string, token: number): void {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      if (token !== this.imageToken || this.lost) return;
      const gl = this.gl;
      try {
        const texture = this.imageTex ?? this.texture(1, 1, gl.LINEAR);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        this.imageTex = texture;
        this.imageSize = { width: image.naturalWidth, height: image.naturalHeight };
        this.restart();
      } catch (error: unknown) {
        // A picture from another origin (the dev loop's page loading the
        // engine's juce:// files) taints the canvas and cannot be uploaded.
        this.onImageFailed?.(error);
      }
    };
    image.onerror = () => {
      if (token === this.imageToken) this.onImageFailed?.(new Error(`could not load ${src}`));
    };
    image.src = src;
  }

  /** Called when a picture cannot be drawn through WebGL; the caller falls
      back to drawing it with CSS, unfiltered. */
  onImageFailed: ((error: unknown) => void) | undefined;

  private onLost = (event: Event): void => {
    // Asking to be restored is what preventDefault means here.
    event.preventDefault();
    this.lost = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  };

  private onRestored = (): void => {
    this.lost = false;
    try {
      this.init();
      this.restart();
    } catch (error: unknown) {
      console.error('The rack background could not be restored', error);
    }
  };
}
