import type { PluginFormat } from './legacyPlugins';
import { pluginIdentityKey } from './patches';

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

export interface PluginThumbnailState {
  /** Identity key (`pluginIdentityKey`) → `data:` URL. */
  images: ReadonlyMap<string, string>;
  /** Identity key → the last outcome of a capture or choice the user asked
      for. Automatic captures never report. */
  status: ReadonlyMap<string, ThumbnailStatus>;
}

export const EMPTY_THUMBNAILS: PluginThumbnailState = { images: new Map(), status: new Map() };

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
