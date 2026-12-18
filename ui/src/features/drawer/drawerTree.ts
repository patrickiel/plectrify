import {
  groupPluginsByMaker,
  patchGroups,
  type PatchHeadingKind,
} from '../../lib/engine/drawerGroups';
import {
  isFavoritePatch,
  isFavoritePlugin,
  patchTags,
  pluginTags,
  tagNames,
  type DrawerTagState,
} from '../../lib/engine/drawerTags';
import type { CataloguePackage } from '../../lib/engine/catalogue';
import type { DrawerBarKey, Patch, PluginInfo } from '../../lib/engine/types';
import { pluginFormatOf } from '../../lib/engine/legacyPlugins';
import { patchTitleOverride } from '../../lib/engine/patches';

/**
 * The shape the module drawer draws: two bars, Patches and Plugins, each with
 * its automatic headings and the tag chips that filter it.
 *
 * Pure over the lists the drawer already holds — the same doctrine
 * `drawerGroups.ts` states for the grouping it composes: the component stays
 * presentation, and the filtering, the counting and the flattening stay
 * testable.
 *
 * **A filter flattens.** While a search or a tag narrows the list, a bar is
 * one A–Z grid with no headings: what was asked for is the answer, and
 * headings over a handful of matches only spread them out.
 */

/** Which plugin format the drawer shows. `legacy` is the older single-file
    format, shown to the user only as its file extension (legacyPlugins.ts). */
export type DrawerFormatFilter = 'all' | 'vst3' | 'legacy';

/** Everything that narrows the drawer: the search, the format switch, and the
    chips — Favourites and any number of tags, which must all hold (AND). */
export interface DrawerFilter {
  query: string;
  format: DrawerFormatFilter;
  favorites: boolean;
  tags: readonly string[];
}

export const NO_FILTER: DrawerFilter = { query: '', format: 'all', favorites: false, tags: [] };

/** One filter chip in a bar: `tag` null is Favourites. `count` is how many of
    the bar's items it would leave if added to what is already chosen. */
export interface TagChip {
  tag: string | null;
  count: number;
  selected: boolean;
}

export interface DrawerHeading<T> {
  /** Empty for the one heading-less grid a filter flattens a bar into. */
  key: string;
  label: string;
  kind?: PatchHeadingKind;
  /** A TONE3000 heading's gear alone, drawn after the wordmark. */
  detail?: string;
  items: T[];
}

export interface DrawerBar<T> {
  key: DrawerBarKey;
  /** Items shown after every filter. */
  count: number;
  /** Items in the bar before any filter — what tells "nothing here" from
      "nothing matches". */
  total: number;
  headings: DrawerHeading<T>[];
  chips: TagChip[];
}

export interface DrawerTree {
  patches: DrawerBar<Patch>;
  plugins: DrawerBar<PluginInfo>;
  /** Whether the bars are flattened (see the module comment). */
  flat: boolean;
}

/** What a patch tile is titled — the same title loading it puts on a card. */
export function patchTitle(patch: Patch): string {
  return patchTitleOverride(patch) ?? patch.name;
}

const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

// One search over both kinds: a patch matches on its own name, its plugin or
// its tags; a plugin on its name, vendor or tags (as the old picker did —
// "neural" should find the Archetypes even though none of them carry the
// maker's name in their own).
export function matchPatch(patch: Patch, q: string, tags: readonly string[] = []): boolean {
  return [patch.name, patch.displayName ?? '', patch.pluginName, ...tags].some((s) =>
    s.toLowerCase().includes(q),
  );
}

//
// A plugin also answers to its file type, so typing ".so" (or ".dll", or
// "vst3") narrows the list by format without the toggle. Matched as a whole
// token — "so" alone must not pull every plugin whose type happens to be .so
// into a search for "soulforce".
export function matchPlugin(
  plugin: PluginInfo,
  q: string,
  legacyExtension?: string,
  tags: readonly string[] = [],
): boolean {
  if ([plugin.name, plugin.manufacturer ?? '', ...tags].some((s) => s.toLowerCase().includes(q)))
    return true;
  const type =
    pluginFormatOf(plugin.format) === 'legacy' ? legacyExtension?.toLowerCase() : '.vst3';
  return type !== undefined && (q === type || q === type.slice(1));
}

/** Whether the library holds both formats — the only case the format toggle
    has anything to choose between, and so the only case it is shown. */
export function hasBothFormats(plugins: readonly PluginInfo[]): boolean {
  let vst3 = false;
  let legacy = false;
  for (const p of plugins) {
    if (pluginFormatOf(p.format) === 'legacy') legacy = true;
    else vst3 = true;
    if (vst3 && legacy) return true;
  }
  return false;
}

/** What one bar needs to know about its kind of item. */
interface BarItems<T> {
  items: readonly T[];
  /** Search and format: what the chips count within. */
  base: (item: T) => boolean;
  tags: (item: T) => string[];
  favorite: (item: T) => boolean;
  title: (item: T) => string;
  headings: (items: T[]) => DrawerHeading<T>[];
}

function buildBar<T>(
  key: DrawerBarKey,
  source: BarItems<T>,
  filter: DrawerFilter,
  allTags: readonly string[],
  flat: boolean,
): DrawerBar<T> {
  const base = source.items.filter(source.base);
  const chosen = (item: T, extraTag?: string | null) => {
    const tags = source.tags(item);
    return (
      (!(filter.favorites || extraTag === null) || source.favorite(item)) &&
      filter.tags.every((t) => tags.includes(t)) &&
      (typeof extraTag !== 'string' || tags.includes(extraTag))
    );
  };
  const shown = base.filter((item) => chosen(item));
  const chips: TagChip[] = [null, ...allTags]
    .map((tag) => ({
      tag,
      count: base.filter((item) => chosen(item, tag)).length,
      selected: tag === null ? filter.favorites : filter.tags.includes(tag),
    }))
    .filter((chip) => chip.count > 0 || chip.selected);
  const headings = flat
    ? shown.length > 0
      ? [
          {
            key: '',
            label: '',
            items: [...shown].sort((a, b) =>
              nameCollator.compare(source.title(a), source.title(b)),
            ),
          },
        ]
      : []
    : source.headings(shown);
  return { key, count: shown.length, total: source.items.length, headings, chips };
}

/** The drawer's whole shape for one set of lists and one filter. `plugins` is
    what the drawer offers — hidden plugins already left out. */
export function buildDrawerTree(input: {
  patches: readonly Patch[];
  plugins: readonly PluginInfo[];
  packages: readonly CataloguePackage[];
  tagState: DrawerTagState;
  filter: DrawerFilter;
  /** The older format's extension on this OS, for the search. */
  legacyExtension?: string;
}): DrawerTree {
  const { tagState, filter } = input;
  const q = filter.query.trim().toLowerCase();
  const flat = q !== '' || filter.favorites || filter.tags.length > 0;
  const allTags = tagNames(input.patches, input.plugins, tagState);

  const patches = buildBar<Patch>(
    'patches',
    {
      items: input.patches,
      base: (p) => !q || matchPatch(p, q, patchTags(p, tagState)),
      tags: (p) => patchTags(p, tagState),
      favorite: (p) => isFavoritePatch(p, tagState),
      title: patchTitle,
      headings: (items) =>
        patchGroups(items, input.packages).map(({ patches: groupItems, ...heading }) => ({
          ...heading,
          items: groupItems,
        })),
    },
    filter,
    allTags,
    flat,
  );

  // The format switch narrows the plugins alone: patches are found by what
  // they sound like, not by the file type of the plugin under them.
  const plugins = buildBar<PluginInfo>(
    'plugins',
    {
      items: input.plugins,
      base: (p) =>
        (filter.format === 'all' || pluginFormatOf(p.format) === filter.format) &&
        (!q || matchPlugin(p, q, input.legacyExtension, pluginTags(p, tagState))),
      tags: (p) => pluginTags(p, tagState),
      favorite: (p) => isFavoritePlugin(p, tagState),
      title: (p) => p.name,
      headings: (items) =>
        groupPluginsByMaker(items).map(([maker, makerPlugins]) => ({
          key: maker,
          label: maker,
          items: makerPlugins,
        })),
    },
    filter,
    allTags,
    flat,
  );

  return { patches, plugins, flat };
}

/** Which bar shows open — always one. The stored choice
    (`AppSettings.drawerOpenBar`) when there is one; before the user has
    chosen, Patches when there are any and Plugins otherwise. */
export function resolveOpenBar(stored: DrawerBarKey | null, tree: DrawerTree): DrawerBarKey {
  if (stored !== null) return stored;
  return tree.patches.total > 0 ? 'patches' : 'plugins';
}

/** The bar holding one of these ids, Patches first — the one a reveal opens. */
export function barWith(tree: DrawerTree, ids: ReadonlySet<string>): DrawerBarKey | undefined {
  if (tree.patches.headings.some((h) => h.items.some((p) => ids.has(p.id)))) return 'patches';
  if (tree.plugins.headings.some((h) => h.items.some((p) => ids.has(p.id)))) return 'plugins';
  return undefined;
}
