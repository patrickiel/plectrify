import type { PluginFormat } from './legacyPlugins';
import type { HiddenPlugin, PluginInfo } from './types';
import { pluginIdentityKey } from './patches';
import { visiblePlugins } from './hiddenPlugins';

/**
 * The module drawer's pictures of plugins (issue #26): a capture of the
 * plugin's own editor, taken the first time it is opened, or an image the user
 * chose. The engine owns the files (`plugin-thumbnails/` in the data root), and
 * the web view serves them: each picture arrives as an address and a size,
 * never its bytes, so the page holds a short string per plugin and the browser
 * loads only what it draws. The page only keeps them by the plugin's
 * identity — name + format, exactly as `hiddenPlugins` does — so a plugin moved
 * to another folder keeps its picture.
 *
 * A module card shows the same picture (issue #84), unless the card's own
 * choice or the global setting hides it, and a TONE3000 tone's photo wins over
 * it. The picture's actions live on the drawer's plugin entries.
 *
 * A capture or choice the user asked for also reports how it went, so the
 * drawer's picture menu can say "capturing…" and, when it did not work, why.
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

/** A picture's size in pixels. */
export interface PictureSize {
  width: number;
  height: number;
}

/** One of the engine's smaller copies of a picture, for the drawer. */
export interface PictureCopy {
  height: number;
  /** Its address. */
  image: string;
}

export interface PluginThumbnailState {
  /** Identity key (`pluginIdentityKey`) → the picture's address. */
  images: ReadonlyMap<string, string>;
  /** Identity key → the picture's size, sent with it, so the drawer lays a
      tile out at its final width before its picture has loaded. Absent when
      the engine did not know it. */
  sizes: ReadonlyMap<string, PictureSize>;
  /** Identity key → the engine's smaller copies of the picture, shortest
      first (`PluginThumbnailStore::copyHeights`). A browser decodes a picture
      at its own size however small it is drawn, so the drawer shows the
      shortest copy tall enough for its tile (`drawerPictureFor`). */
  copies: ReadonlyMap<string, readonly PictureCopy[]>;
  /** Identity key → the last outcome of a capture or choice the user asked
      for. Automatic captures never report. */
  status: ReadonlyMap<string, ThumbnailStatus>;
  batch: ThumbnailBatchState;
}

export const EMPTY_THUMBNAILS: PluginThumbnailState = {
  images: new Map(),
  sizes: new Map(),
  copies: new Map(),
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

  const event = data as { image?: unknown; width?: unknown; height?: unknown; copies?: unknown };
  const image = event.image;
  const images = new Map(state.images);
  const sizes = new Map(state.sizes);
  const copies = new Map(state.copies);
  if (typeof image === 'string' && image !== '') {
    images.set(key, image);
    const { width, height } = event;
    if (typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0)
      sizes.set(key, { width, height });
    else sizes.delete(key);
    const valid = copiesOf(event.copies);
    if (valid.length > 0) copies.set(key, valid);
    else copies.delete(key);
  } else if (images.delete(key)) {
    sizes.delete(key);
    copies.delete(key);
  } else return state;

  return { ...state, images, sizes, copies };
}

/** The well-formed copies in an event, shortest first. */
function copiesOf(data: unknown): PictureCopy[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter(
      (c): c is PictureCopy =>
        typeof (c as PictureCopy | null)?.height === 'number' &&
        (c as PictureCopy).height > 0 &&
        typeof (c as PictureCopy).image === 'string' &&
        (c as PictureCopy).image !== '',
    )
    .map((c) => ({ height: c.height, image: c.image }))
    .sort((a, b) => a.height - b.height);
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

/** Everything known about one plugin's picture: its address, its size when
    the engine sent one, and its smaller copies, shortest first. */
export interface PluginPicture {
  image: string;
  size?: PictureSize;
  copies: readonly PictureCopy[];
}

/** A plugin's picture, if it has one — what a module card is handed, so it
    can pick the copy its own measured size needs (`pictureCopyFor`). */
export function pluginPictureFor(
  state: PluginThumbnailState,
  plugin: { name: string; format?: PluginFormat },
): PluginPicture | undefined {
  const key = pluginIdentityKey(plugin.name, plugin.format);
  const image = state.images.get(key);
  if (image === undefined) return undefined;
  return { image, size: state.sizes.get(key), copies: state.copies.get(key) ?? [] };
}

/**
 * What to draw for a picture that needs to be `height` device pixels tall: the
 * shortest of the engine's copies at least that tall, or the picture itself
 * when none is (or the engine sent none). A browser decodes a picture at its
 * own size however small it is drawn, so a rack of cards must not each decode
 * a 600×400 original.
 */
export function pictureCopyFor(picture: PluginPicture, height: number): string {
  return picture.copies.find((c) => c.height >= height)?.image ?? picture.image;
}

/** `pictureCopyFor` for a plugin the drawer shows. */
export function drawerPictureFor(
  state: PluginThumbnailState,
  plugin: { name: string; format?: PluginFormat },
  height: number,
): string | undefined {
  const picture = pluginPictureFor(state, plugin);
  return picture && pictureCopyFor(picture, height);
}

/** The size of a plugin's picture, when the engine sent one. */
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

/** One line for the picture menu, saying what went wrong and what to do. */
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
