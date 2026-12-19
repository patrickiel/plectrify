import { pluginFormatOf, type PluginFormat } from './legacyPlugins';
import type { AppSettings, FavoritesSort, Patch, PluginInfo } from './types';

const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * Tags and favourites: the drawer's personal layer.
 *
 * The drawer's headings are automatic (`drawerGroups.ts`) — nobody files
 * anything. What the user adds on top is tags: flat words, any number per
 * item, on patches and plugins alike, which the drawer offers as filter chips.
 * Favourites are the one built-in tag (issue #89), kept in lists of their own
 * so a star is a single toggle rather than a word to type.
 *
 * Everything lives in `settings.json`, never in a patch file: a pack's patches
 * are read-only, plugins have no file of ours at all, and one place for both
 * is what lets a rename or a delete reach every tagged item at once. It is
 * therefore backed up, reset and shared by the standalone and the plugin
 * build like the rest of the settings.
 *
 * **Categories became tags.** Before tags, a patch carried one `category`
 * (a heading path the user typed, or a pack's `patch.json` set). A patch with
 * no entry in `patchTags` still answers with that category as its one tag, so
 * nothing anyone filed is lost and no patch file has to be rewritten: the
 * first edit to a patch's tags writes its entry, and from then on the entry
 * is the whole answer.
 */

/** The stored half: what `AppSettings` carries. */
export type DrawerTagState = Pick<
  AppSettings,
  | 'patchTags'
  | 'pluginTags'
  | 'favoritePatches'
  | 'favoritePlugins'
  | 'favoriteOrder'
  | 'favoriteCustomOrder'
>;

export const EMPTY_TAG_STATE: DrawerTagState = {
  patchTags: {},
  pluginTags: {},
  favoritePatches: [],
  favoritePlugins: [],
  favoriteOrder: [],
  favoriteCustomOrder: [],
};

/** How long a tag may be. A chip, not a description. */
export const MAX_TAG_LENGTH = 40;

/** A tag as typed, cleaned: trimmed, inner runs of space collapsed, cut to
    length. Empty means "not a tag". */
export function cleanTag(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH).trim();
}

/** How a plugin is named in `pluginTags` and `favoritePlugins`: its identity
    (format + name, as `hiddenPlugins` and `pluginIdentityKey` read it), never
    `PluginInfo.id`, which hashes the file's path and would lose the tags the
    day the plugin moved folder. The format comes first and has no slash in it,
    so the first `/` separates the two whatever the name holds. */
export function pluginTagKey(plugin: { name: string; format?: PluginFormat }): string {
  return `${pluginFormatOf(plugin.format)}/${plugin.name}`;
}

/** A category read as the tag it became: the heading path as the drawer used
    to print it ("Live / Clean"), whichever separator it was typed with — any
    slash, spaced or not, and the " · " older patches were stored under. */
function categoryTag(category: string | undefined): string[] {
  const path = (category ?? '')
    .split(/[/·]/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  const tag = cleanTag(path.join(' / '));
  return tag ? [tag] : [];
}

export function patchTags(patch: Pick<Patch, 'id' | 'category'>, state: DrawerTagState): string[] {
  return state.patchTags[patch.id] ?? categoryTag(patch.category);
}

export function pluginTags(
  plugin: { name: string; format?: PluginFormat },
  state: DrawerTagState,
): string[] {
  return state.pluginTags[pluginTagKey(plugin)] ?? [];
}

export function isFavoritePatch(patch: Pick<Patch, 'id'>, state: DrawerTagState): boolean {
  return state.favoritePatches.includes(patch.id);
}

export function isFavoritePlugin(
  plugin: { name: string; format?: PluginFormat },
  state: DrawerTagState,
): boolean {
  return state.favoritePlugins.includes(pluginTagKey(plugin));
}

/** One drawer item, whichever kind: what the tag operations below act on. */
export type TagSubject =
  | { kind: 'patch'; patch: Pick<Patch, 'id' | 'category'> }
  | { kind: 'plugin'; plugin: Pick<PluginInfo, 'name' | 'format'> };

/** A favourite's name in `favoriteOrder` and `favoriteCustomOrder`, which
    hold patches and plugins in one list: the kind, then the key the kind's
    own list uses. */
export function favoriteKey(subject: TagSubject): string {
  return subject.kind === 'patch'
    ? `patch:${subject.patch.id}`
    : `plugin:${pluginTagKey(subject.plugin)}`;
}

export function tagsOf(subject: TagSubject, state: DrawerTagState): string[] {
  return subject.kind === 'patch'
    ? patchTags(subject.patch, state)
    : pluginTags(subject.plugin, state);
}

export function isFavorite(subject: TagSubject, state: DrawerTagState): boolean {
  return subject.kind === 'patch'
    ? isFavoritePatch(subject.patch, state)
    : isFavoritePlugin(subject.plugin, state);
}

/** The settings change that writes one item's whole tag list. An empty list
    is stored as one (not deleted) for a patch: deleting the entry would hand
    the patch back its old category. */
function writeTags(
  subject: TagSubject,
  tags: string[],
  state: DrawerTagState,
): Partial<DrawerTagState> {
  if (subject.kind === 'patch')
    return { patchTags: { ...state.patchTags, [subject.patch.id]: tags } };
  const key = pluginTagKey(subject.plugin);
  const next = { ...state.pluginTags };
  if (tags.length > 0) next[key] = tags;
  else delete next[key];
  return { pluginTags: next };
}

/** The spelling a typed tag takes: an existing tag that differs only in case
    wins, so "live" typed next to an existing "Live" joins it instead of
    starting a second chip. */
export function canonicalTag(raw: string, existing: readonly string[]): string {
  const tag = cleanTag(raw);
  return existing.find((t) => t.toLowerCase() === tag.toLowerCase()) ?? tag;
}

export function addTag(
  subject: TagSubject,
  raw: string,
  state: DrawerTagState,
  existing: readonly string[],
): Partial<DrawerTagState> {
  const tag = canonicalTag(raw, existing);
  const current = tagsOf(subject, state);
  if (!tag || current.includes(tag)) return {};
  return writeTags(subject, [...current, tag], state);
}

export function removeTag(
  subject: TagSubject,
  tag: string,
  state: DrawerTagState,
): Partial<DrawerTagState> {
  const current = tagsOf(subject, state);
  if (!current.includes(tag)) return {};
  return writeTags(
    subject,
    current.filter((t) => t !== tag),
    state,
  );
}

export function setFavorite(
  subject: TagSubject,
  on: boolean,
  state: DrawerTagState,
): Partial<DrawerTagState> {
  const toggle = (list: string[], key: string) =>
    on ? (list.includes(key) ? list : [...list, key]) : list.filter((k) => k !== key);
  const key = favoriteKey(subject);
  // Starring appends to the one list both kinds share, which is what
  // "Recently starred" reads; the custom order only ever loses a key here —
  // something starred later joins it at the end (see `orderFavorites`).
  const order = {
    favoriteOrder: toggle(state.favoriteOrder, key),
    favoriteCustomOrder: on
      ? state.favoriteCustomOrder
      : state.favoriteCustomOrder.filter((k) => k !== key),
  };
  return subject.kind === 'patch'
    ? { favoritePatches: toggle(state.favoritePatches, subject.patch.id), ...order }
    : { favoritePlugins: toggle(state.favoritePlugins, pluginTagKey(subject.plugin)), ...order };
}

/** Favourites in the chosen order. `keys` are the items' `favoriteKey`s and
    `names` their titles, both in the same (any) order; what comes back is
    those keys reordered.

    - `name`: A–Z, the default — what plugin browsers do, and how the other
      two tabs read.
    - `starred`: most recently starred first, by `favoriteOrder`. Anything
      starred before that list existed counts as oldest, A–Z among itself.
    - `custom`: the user's dragged order; whatever it does not name yet
      (starred since, or never dragged) follows it in the order starred, so
      a new favourite lands at the end, where a bookmark bar puts one. */
export function orderFavorites(
  keys: readonly string[],
  names: readonly string[],
  sort: FavoritesSort,
  state: Pick<DrawerTagState, 'favoriteOrder' | 'favoriteCustomOrder'>,
): string[] {
  const nameOf = new Map(keys.map((k, i) => [k, names[i]]));
  const byName = (a: string, b: string) => nameCollator.compare(nameOf.get(a)!, nameOf.get(b)!);
  const starred = new Map(state.favoriteOrder.map((k, i) => [k, i]));
  const starredAt = (k: string) => starred.get(k) ?? -1;
  const sorted = [...keys];
  if (sort === 'name') return sorted.sort(byName);
  if (sort === 'starred') return sorted.sort((a, b) => starredAt(b) - starredAt(a) || byName(a, b));
  const placed = new Map(state.favoriteCustomOrder.map((k, i) => [k, i]));
  return sorted.sort((a, b) => {
    const pa = placed.get(a);
    const pb = placed.get(b);
    if (pa !== undefined && pb !== undefined) return pa - pb;
    if (pa !== undefined) return -1;
    if (pb !== undefined) return 1;
    return starredAt(a) - starredAt(b) || byName(a, b);
  });
}

/** The custom order after dropping `key` beside `target` (before it, or
    after when `after`), in `keys` — every favourite in the order shown, not
    just the ones a search left on screen, so a drop while searching moves
    one item and leaves the rest where they were. */
export function moveFavorite(
  keys: readonly string[],
  key: string,
  target: string,
  after: boolean,
): string[] {
  if (key === target) return [...keys];
  const rest = keys.filter((k) => k !== key);
  const at = rest.indexOf(target);
  if (at < 0) return [...keys];
  rest.splice(after ? at + 1 : at, 0, key);
  return rest;
}

/** How many of the drawer's items carry each tag in use. */
export function tagCounts(
  patches: readonly Pick<Patch, 'id' | 'category'>[],
  plugins: readonly Pick<PluginInfo, 'name' | 'format'>[],
  state: DrawerTagState,
): Map<string, number> {
  const counts = new Map<string, number>();
  const count = (tags: string[]) => {
    for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  };
  for (const patch of patches) count(patchTags(patch, state));
  for (const plugin of plugins) count(pluginTags(plugin, state));
  return counts;
}

/** Every tag in use, most used first, then A–Z: the order the chips are
    offered in. Counted over the items the drawer has, so a tag left only on
    a deleted patch is not offered. */
export function tagNames(
  patches: readonly Pick<Patch, 'id' | 'category'>[],
  plugins: readonly Pick<PluginInfo, 'name' | 'format'>[],
  state: DrawerTagState,
): string[] {
  const counts = tagCounts(patches, plugins, state);
  return [...counts.keys()].sort(
    (a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b, undefined, { numeric: true }),
  );
}

/** Which store a tag lives in. Patches and plugins keep separate tags: a
    tag is renamed, deleted and offered within its own kind only. */
export type TagKind = 'patch' | 'plugin';

/** Rename a tag on every card of one kind, or with `to` empty delete it
    there. A patch that only had the tag through its old category gets an
    entry of its own, since its category is not ours to rewrite. Renaming onto
    a tag that already exists merges the two. */
function rewriteTag(
  kind: TagKind,
  from: string,
  to: string,
  patches: readonly Pick<Patch, 'id' | 'category'>[],
  state: DrawerTagState,
): Partial<DrawerTagState> {
  const map = (tags: string[]) => {
    const next = tags.flatMap((t) => (t === from ? (to ? [to] : []) : [t]));
    return [...new Set(next)];
  };
  if (kind === 'patch') {
    const nextPatchTags = { ...state.patchTags };
    for (const patch of patches) {
      const tags = patchTags(patch, state);
      if (tags.includes(from)) nextPatchTags[patch.id] = map(tags);
    }
    return { patchTags: nextPatchTags };
  }
  const nextPluginTags: Record<string, string[]> = {};
  for (const [key, tags] of Object.entries(state.pluginTags)) {
    const next = tags.includes(from) ? map(tags) : tags;
    if (next.length > 0) nextPluginTags[key] = next;
  }
  return { pluginTags: nextPluginTags };
}

export function renameTag(
  kind: TagKind,
  from: string,
  raw: string,
  patches: readonly Pick<Patch, 'id' | 'category'>[],
  plugins: readonly Pick<PluginInfo, 'name' | 'format'>[],
  state: DrawerTagState,
): Partial<DrawerTagState> {
  const inUse = kind === 'patch' ? tagNames(patches, [], state) : tagNames([], plugins, state);
  const to = canonicalTag(
    raw,
    inUse.filter((t) => t !== from),
  );
  if (!to || to === from) return {};
  return rewriteTag(kind, from, to, patches, state);
}

export function deleteTag(
  kind: TagKind,
  tag: string,
  patches: readonly Pick<Patch, 'id' | 'category'>[],
  state: DrawerTagState,
): Partial<DrawerTagState> {
  return rewriteTag(kind, tag, '', patches, state);
}

/** The persisted maps, validated: string → list of distinct cleaned tags.
    Shared by both maps; an empty list is kept, since for a patch it means
    "no tags", which is not the same as "no entry". */
export function normalizeTagMap(value: unknown): Record<string, string[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, tags] of Object.entries(value)) {
    if (!key || !Array.isArray(tags)) continue;
    out[key] = [
      ...new Set(tags.filter((t): t is string => typeof t === 'string').map(cleanTag)),
    ].filter(Boolean);
  }
  return out;
}
