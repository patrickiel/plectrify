import {
  groupPluginsByMaker,
  makerTagNames,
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
    chips — Favourites, and any number of tags, of which one must hold (OR).
    Patches and plugins keep separate tags, so each tab has its own chosen
    ones; Favourites, the search and the format are one choice for both. */
export interface DrawerFilter {
  query: string;
  format: DrawerFormatFilter;
  favorites: boolean;
  tags: Readonly<Record<DrawerBarKey, readonly string[]>>;
}

export const NO_FILTER: DrawerFilter = {
  query: '',
  format: 'all',
  favorites: false,
  tags: { patches: [], plugins: [] },
};

/** One filter chip in a bar: `tag` null is Favourites. `count` is how many of
    the bar's items carry it within the rest of the filter: for a tag, the
    search, format and Favourites; for Favourites, the chosen tags too. `auto`
    marks a plugin maker's chip, which nobody added and nobody can rename or
    delete (see `buildDrawerTree`). */
export interface TagChip {
  tag: string | null;
  count: number;
  selected: boolean;
  auto?: true;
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
  /** Tags the bar's items carry without anyone adding them, chipped after
      the user's own; one a user tag already names is that chip. */
  autoTags: readonly string[] = [],
): DrawerBar<T> {
  const chosenTags = filter.tags[key];
  const base = source.items.filter(source.base);
  // Chosen tags combine with OR — "Clean or Crunch", "this company or that
  // one" — and Favourites narrows whatever they leave. So a tag's chip counts
  // what carries it within Favourites alone, and choosing one hides no other:
  // every chip still says what adding it would bring in.
  const favoriteOk = (item: T) => !filter.favorites || source.favorite(item);
  const tagOk = (item: T) => {
    if (chosenTags.length === 0) return true;
    const tags = source.tags(item);
    return chosenTags.some((t) => tags.includes(t));
  };
  const shown = base.filter((item) => favoriteOk(item) && tagOk(item));
  const carries = (item: T, tag: string | null) =>
    tag === null ? source.favorite(item) : source.tags(item).includes(tag);
  const chipFor = (tag: string | null): TagChip => ({
    tag,
    count: base.filter(
      (item) => carries(item, tag) && (tag === null ? tagOk(item) : favoriteOk(item)),
    ).length,
    selected: tag === null ? filter.favorites : chosenTags.includes(tag),
  });
  // Shown while anything the search and format leave carries it, whatever
  // else is chosen: a chip that vanished when another was picked could not
  // be added to it.
  const offered = (chip: TagChip) => chip.selected || base.some((item) => carries(item, chip.tag));
  const chips: TagChip[] = [
    ...[null, ...allTags].map(chipFor),
    ...autoTags
      .filter((tag) => !allTags.includes(tag))
      .map((tag): TagChip => ({ ...chipFor(tag), auto: true })),
  ].filter(offered);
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
  const flat =
    q !== '' ||
    filter.favorites ||
    filter.tags.patches.length > 0 ||
    filter.tags.plugins.length > 0;

  // Every plugin also carries its maker as a tag, so a company is a chip like
  // any other: the makers that have a heading (makerTagNames), counted over
  // the whole list so the chips do not come and go with the filter. Not
  // stored and not on patches — a patch is found by its sound, and the maker
  // of the plugin under it is the Plugins tab's question.
  const makers = makerTagNames(input.plugins);
  const makerChips = [...makers].sort((a, b) => nameCollator.compare(a, b));
  const tagsOfPlugin = (p: PluginInfo) => {
    const own = pluginTags(p, tagState);
    const maker = p.manufacturer?.trim();
    return maker && makers.has(maker) && !own.includes(maker) ? [...own, maker] : own;
  };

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
    tagNames(input.patches, [], tagState),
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
      tags: tagsOfPlugin,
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
    tagNames([], input.plugins, tagState),
    flat,
    makerChips,
  );

  return { patches, plugins, flat };
}

/** How many of a bar's items the drawer draws at once: a few rows past the
    tallest drawer's first screen of tiles. */
export const FIRST_DRAWN_ITEMS = 60;

/** How many more it draws at each step after that, until it has them all:
    few enough that a step fits between two frames' worth of scrolling. */
export const LATER_DRAWN_ITEMS = 30;

/** One heading as drawn: `items` is the part of `heading.items` inside the
    limit, so the heading still counts everything filed under it. */
export interface DrawnHeading<T> {
  heading: DrawerHeading<T>;
  items: T[];
}

/**
 * The first `limit` items of a bar, in the order it lists them, with the
 * headings they fall under — what the drawer draws of a long list.
 *
 * A tile costs about half a millisecond to create and as much to keep
 * painted, so a library of 600 patches and 500 plugins held the page for a
 * third of a second each time the drawer opened, a tab was chosen or a search
 * flattened the list. The drawer draws this much at once and the rest in
 * steps straight after, so the page is held for one step at a time.
 */
export function drawnHeadings<T>(
  headings: readonly DrawerHeading<T>[],
  limit: number,
): { headings: DrawnHeading<T>[]; more: boolean } {
  const drawn: DrawnHeading<T>[] = [];
  let left = limit;
  for (const heading of headings) {
    if (left <= 0) return { headings: drawn, more: true };
    const items = heading.items.length <= left ? heading.items : heading.items.slice(0, left);
    drawn.push({ heading, items });
    left -= heading.items.length;
  }
  return { headings: drawn, more: left < 0 };
}

/** How many of a bar's items have to be drawn for every one of `ids` to be
    among them, or 0 when it holds none — how far a reveal has to draw. */
export function drawnThrough<T extends { id: string }>(
  headings: readonly DrawerHeading<T>[],
  ids: ReadonlySet<string>,
): number {
  let index = 0;
  let through = 0;
  for (const heading of headings)
    for (const item of heading.items) {
      index++;
      if (ids.has(item.id)) through = index;
    }
  return through;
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
