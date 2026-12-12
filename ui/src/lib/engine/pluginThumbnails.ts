import type { PluginFormat } from './legacyPlugins';
import type { HiddenPlugin, PluginInfo } from './types';
import { pluginIdentityKey } from './patches';
import { visiblePlugins } from './hiddenPlugins';

/**
 * The module drawer's pictures of plugins (issue #26): a capture of the
 * plugin's own editor, taken the first time it is opened, or an image the user
 * chose. The engine owns the files (`plugin-thumbnails/` in the data root) and
 * sends each picture as a data URL; the page only keeps them by the plugin's
 * identity — name + format, exactly as `hiddenPlugins` does — so a plugin moved
 * to another folder keeps its picture.
 *
 * A capture or choice the user asked for also reports how it went, so the
 * module menu can say "capturing…" and, when it did not work, why.
 */

/** Why a capture or choice the user asked for produced no picture. Tokens, so
    the wording lives here (`describeThumbnailFailure`) rather than in C++. */
export type ThumbnailFailure =
  'blank' | 'noEditor' | 'unavailable' | 'closed' | 'unreadable' | 'writeFailed';

export interface ThumbnailStatus {
  phase: 'capturing' | 'done' | 'failed';
  reason?: ThumbnailFailure;
}

/** A run that captures many plugins' pictures in one go (Settings → Plugin
    pictures). Standalone only. Counts are of the run in progress, or of the
    last one once `finished`. */
export interface ThumbnailBatchState {
  running: boolean;
  /** Set on the push that ends a run, and kept until the next one starts, so
      the card can say how it went. */
  finished: boolean;
  /** Stop was asked for (the run winds down, or wound down, early). */
  stopped: boolean;
  total: number;
  captured: number;
  failed: number;
  /** Plugins left out because one took Plectrify down during an earlier run. */
  skipped: number;
  /** The plugin whose editor is open right now, empty between two. */
  current: string;
  /** Plugins later runs skip, because Plectrify closed while their editor was
      open in one. Capturing one by hand takes it off. */
  crashed: string[];
  /** The plugin the previous launch died with, if it died in a run. */
  crashedLastLaunch: string;
}

export const IDLE_THUMBNAIL_BATCH: ThumbnailBatchState = {
  running: false,
  finished: false,
  stopped: false,
  total: 0,
  captured: 0,
  failed: 0,
  skipped: 0,
  current: '',
  crashed: [],
  crashedLastLaunch: '',
};

/** A picture's size in pixels, as its file states it. */
export interface PictureSize {
  width: number;
  height: number;
}

export interface PluginThumbnailState {
  /** Identity key (`pluginIdentityKey`) → `data:` URL. */
  images: ReadonlyMap<string, string>;
  /** Identity key → the picture's size, read from its header on arrival, so
      the drawer can lay a tile out at its final width before the picture is
      decoded — or while it is unloaded, far from view. Absent when the header
      could not be read. */
  sizes: ReadonlyMap<string, PictureSize>;
  /** Identity key → the last outcome of a capture or choice the user asked
      for. Automatic captures never report. */
  status: ReadonlyMap<string, ThumbnailStatus>;
  batch: ThumbnailBatchState;
}

export const EMPTY_THUMBNAILS: PluginThumbnailState = {
  images: new Map(),
  sizes: new Map(),
  status: new Map(),
  batch: IDLE_THUMBNAIL_BATCH,
};

const FAILURES: readonly ThumbnailFailure[] = [
  'blank',
  'noEditor',
  'unavailable',
  'closed',
  'unreadable',
  'writeFailed',
];

function identityOf(data: unknown): string | null {
  const event = data as { name?: unknown; format?: unknown } | null;
  if (typeof event?.name !== 'string' || event.name === '') return null;
  const format: PluginFormat = event.format === 'legacy' ? 'legacy' : 'vst3';
  return pluginIdentityKey(event.name, format);
}

/** The state after a `pluginThumbnail` event: a picture added or replaced, or
    removed when the event carries none. Malformed events change nothing. */
export function applyThumbnailEvent(
  state: PluginThumbnailState,
  data: unknown,
): PluginThumbnailState {
  const key = identityOf(data);
  if (key === null) return state;

  const image = (data as { image?: unknown }).image;
  const images = new Map(state.images);
  const sizes = new Map(state.sizes);
  if (typeof image === 'string' && image.startsWith('data:image/')) {
    images.set(key, image);
    const size = pictureSize(image);
    if (size) sizes.set(key, size);
    else sizes.delete(key);
  } else if (images.delete(key)) sizes.delete(key);
  else return state;

  return { ...state, images, sizes };
}

/**
 * A `data:` URL's picture size, read from its header: the JPEG frame header
 * (every stored picture is a JPEG, `PluginThumbnailStore`) or a PNG's IHDR.
 * Only as much of the base64 as the header needs is decoded — a few hundred
 * bytes for the engine's JPEGs, a little more behind a large metadata block.
 * Null when it is neither, or damaged.
 */
export function pictureSize(dataUrl: string): PictureSize | null {
  const comma = dataUrl.indexOf(',');
  if (comma < 0 || !dataUrl.slice(0, comma).endsWith(';base64')) return null;
  const body = dataUrl.length - comma - 1;
  for (let chars = 2048; ; chars *= 4) {
    const take = Math.min(body, chars);
    let bytes: Uint8Array;
    try {
      const binary = atob(dataUrl.slice(comma + 1, comma + 1 + take - (take % 4)));
      bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    } catch {
      return null;
    }
    const size = readPictureSize(bytes);
    if (size !== 'more') return size;
    if (take >= body) return null;
  }
}

/** The size from a picture's first bytes; `'more'` when they end before it. */
function readPictureSize(b: Uint8Array): PictureSize | null | 'more' {
  const valid = (width: number, height: number) =>
    width > 0 && height > 0 ? { width, height } : null;
  if (b.length < 4) return 'more';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    if (b.length < 24) return 'more';
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return valid(view.getUint32(16), view.getUint32(20));
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  // Walk the segments to the frame header (any SOFn but the DHT/JPG/DAC
  // markers sharing its range); a scan or the end before one means none.
  for (let i = 2; ;) {
    if (i + 4 > b.length) return 'more';
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 9 > b.length) return 'more';
      return valid((b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]);
    }
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
}

/** The state after a `pluginThumbnailStatus` event. */
export function applyThumbnailStatus(
  state: PluginThumbnailState,
  data: unknown,
): PluginThumbnailState {
  const key = identityOf(data);
  if (key === null) return state;

  const event = data as { phase?: unknown; reason?: unknown };
  const phase = event.phase;
  if (phase !== 'capturing' && phase !== 'done' && phase !== 'failed') return state;

  const next: ThumbnailStatus = { phase };
  if (phase === 'failed') {
    next.reason = FAILURES.includes(event.reason as ThumbnailFailure)
      ? (event.reason as ThumbnailFailure)
      : 'unavailable';
  }

  const status = new Map(state.status);
  status.set(key, next);
  return { ...state, status };
}

function count(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** The state after a `thumbnailBatch` push. An idle push (the answer to a
    request at boot, or a crash-list change) keeps the last run's summary. */
export function applyThumbnailBatch(
  state: PluginThumbnailState,
  data: unknown,
): PluginThumbnailState {
  if (typeof data !== 'object' || data === null) return state;
  const event = data as Record<string, unknown>;
  const crashed = Array.isArray(event.crashed)
    ? event.crashed.filter((n): n is string => typeof n === 'string' && n !== '')
    : [];
  const crashedLastLaunch =
    typeof event.crashedLastLaunch === 'string' ? event.crashedLastLaunch : '';

  const running = event.running === true;
  const finished = event.finished === true;
  if (!running && !finished) {
    return { ...state, batch: { ...state.batch, running: false, crashed, crashedLastLaunch } };
  }

  return {
    ...state,
    batch: {
      running,
      finished,
      stopped: event.stopped === true,
      total: count(event.total),
      captured: count(event.captured),
      failed: count(event.failed),
      skipped: count(event.skipped),
      current: running && typeof event.current === 'string' ? event.current : '',
      crashed,
      crashedLastLaunch,
    },
  };
}

/** Which plugins a run captures: the ones the drawer shows (hidden plugins
    stay out), and of those only the ones without a picture unless every
    picture is to be retaken. */
export function batchTargets(
  plugins: readonly PluginInfo[],
  hidden: readonly HiddenPlugin[],
  state: PluginThumbnailState,
  mode: 'missing' | 'all',
): string[] {
  return visiblePlugins(plugins, hidden)
    .filter((plugin) => mode === 'all' || thumbnailFor(state, plugin) === undefined)
    .map((plugin) => plugin.id);
}

/** One line saying how a finished run went. */
export function describeBatchOutcome(batch: ThumbnailBatchState): string {
  const parts = [`${batch.captured} ${batch.captured === 1 ? 'picture' : 'pictures'} taken`];
  if (batch.failed > 0) parts.push(`${batch.failed} could not be captured`);
  if (batch.skipped > 0) parts.push(`${batch.skipped} skipped`);
  return `${batch.stopped ? 'Stopped. ' : ''}${parts.join(', ')}.`;
}

/** The picture of the plugin a drawer chip or a module hosts, if it has one. */
export function thumbnailFor(
  state: PluginThumbnailState,
  plugin: { name: string; format?: PluginFormat },
): string | undefined {
  return state.images.get(pluginIdentityKey(plugin.name, plugin.format));
}

/** The size of a plugin's picture, when it has one with a readable header. */
export function thumbnailSizeFor(
  state: PluginThumbnailState,
  plugin: { name: string; format?: PluginFormat },
): PictureSize | undefined {
  return state.sizes.get(pluginIdentityKey(plugin.name, plugin.format));
}

/** The last reported outcome for a plugin, if the user asked for anything. */
export function thumbnailStatusFor(
  state: PluginThumbnailState,
  plugin: { name: string; format?: PluginFormat },
): ThumbnailStatus | undefined {
  return state.status.get(pluginIdentityKey(plugin.name, plugin.format));
}

/** One line for the module menu, saying what went wrong and what to do. */
export function describeThumbnailFailure(reason: ThumbnailFailure | undefined): string {
  switch (reason) {
    case 'blank':
      return 'The editor looked empty. Try again once it has drawn, or choose an image.';
    case 'noEditor':
      return 'This plugin has no editor of its own to capture. Choose an image instead.';
    case 'closed':
      return 'The editor was closed before it could be captured.';
    case 'unreadable':
      return 'That file could not be read as an image.';
    case 'writeFailed':
      return 'The picture could not be saved.';
    case 'unavailable':
    default:
      return 'The editor could not be captured. Choose an image instead.';
  }
}
