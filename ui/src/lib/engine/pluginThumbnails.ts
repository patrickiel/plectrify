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

export interface PluginThumbnailState {
  /** Identity key (`pluginIdentityKey`) → `data:` URL. */
  images: ReadonlyMap<string, string>;
  /** Identity key → the last outcome of a capture or choice the user asked
      for. Automatic captures never report. */
  status: ReadonlyMap<string, ThumbnailStatus>;
  batch: ThumbnailBatchState;
}

export const EMPTY_THUMBNAILS: PluginThumbnailState = {
  images: new Map(),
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
  if (typeof image === 'string' && image.startsWith('data:image/')) images.set(key, image);
  else if (!images.delete(key)) return state;

  return { ...state, images };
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
