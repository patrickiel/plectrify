import { describe, expect, it } from 'vitest';
import {
  barWith,
  buildDrawerTree,
  drawnHeadings,
  drawnThrough,
  hasBothFormats,
  NO_FILTER,
  resolveOpenBar,
  type DrawerBar,
  type DrawerFilter,
  type DrawerHeading,
  type DrawerTree,
} from './drawerTree';
import { EMPTY_TAG_STATE, type DrawerTagState } from '../../lib/engine/drawerTags';
import type { CataloguePackage } from '../../lib/engine/catalogue';
import type { FavoritesSort, Patch, PluginInfo } from '../../lib/engine/types';

const patch = (over: Partial<Patch> & { id: string }): Patch => ({
  name: over.id,
  pluginName: 'Mock Amp',
  knobs: [],
  ...over,
});

const pkg = (over: Partial<CataloguePackage> & { id: string }): CataloguePackage => ({
  kind: 'content',
  category: [],
  tags: [],
  name: over.id,
  purpose: '',
  version: '1.0',
  licenseId: 'MIT',
  licenseUrl: '',
  projectUrl: '',
  downloadBytes: 0,
  selfHosted: false,
  installed: true,
  installedVersion: '1.0',
  updateAvailable: false,
  available: true,
  unlisted: false,
  dir: '',
  dependsOn: '',
  ...over,
});

const tone = (gear: string) => ({
  toneId: 1,
  modelId: 1,
  title: 't',
  format: 'nam',
  file: 'f',
  gear,
  creator: { username: 'u' },
});

/** The usual call: patches and plugins, no packages, no tags, no filter. */
const build = (input: {
  patches?: Patch[];
  plugins?: PluginInfo[];
  packages?: CataloguePackage[];
  tags?: Partial<DrawerTagState>;
  favoritesSort?: FavoritesSort;
  /** `tags` are the Patches tab's chosen tags, `pluginTags` the Plugins tab's. */
  filter?: Partial<Omit<DrawerFilter, 'tags'>> & { tags?: string[]; pluginTags?: string[] };
}): DrawerTree =>
  buildDrawerTree({
    patches: input.patches ?? [],
    plugins: input.plugins ?? [],
    packages: input.packages ?? [],
    tagState: { ...EMPTY_TAG_STATE, ...input.tags },
    filter: {
      ...NO_FILTER,
      ...input.filter,
      tags: { patches: input.filter?.tags ?? [], plugins: input.filter?.pluginTags ?? [] },
    },
    legacyExtension: '.so',
    favoritesSort: input.favoritesSort,
  });

const labels = (bar: DrawerBar<unknown>) => bar.headings.map((h) => h.label);
const ids = (bar: DrawerBar<{ id: string }>) =>
  bar.headings.flatMap((h) => h.items.map((i) => i.id));

describe('buildDrawerTree — automatic headings', () => {
  it('reads My patches, then TONE3000 by gear, then the packs', () => {
    const tree = build({
      patches: [
        patch({ id: 'pack1', readOnly: true }),
        patch({ id: 't1', tone3000: tone('pedal') }),
        patch({ id: 'mine' }),
        patch({ id: 't2', tone3000: tone('amp') }),
      ],
      packages: [pkg({ id: 'pack1', name: 'JTM45' })],
    });
    expect(labels(tree.patches)).toEqual([
      'My patches',
      'TONE3000 · Amp',
      'TONE3000 · Pedal',
      'Pack · JTM45',
    ]);
    expect(tree.patches.headings[1].detail).toBe('Amp');
  });

  it('ignores a category for the heading — it is a tag now', () => {
    const tree = build({ patches: [patch({ id: 'a', category: 'Live / Clean' })] });
    expect(labels(tree.patches)).toEqual(['My patches']);
  });

  it('files a pack the catalogue no longer lists under Packs', () => {
    const tree = build({ patches: [patch({ id: 'gone', readOnly: true })] });
    expect(labels(tree.patches)).toEqual(['Packs']);
  });

  it('sorts within a heading by name', () => {
    const tree = build({ patches: [patch({ id: 'b' }), patch({ id: 'a' })] });
    expect(ids(tree.patches)).toEqual(['a', 'b']);
  });

  it('groups plugins by maker', () => {
    const tree = build({
      plugins: [
        { id: '1', name: 'X', manufacturer: 'Acme' },
        { id: '2', name: 'Y', manufacturer: 'Acme' },
        { id: '3', name: 'Z' },
      ],
    });
    expect(labels(tree.plugins)).toEqual(['Acme', 'Other']);
    expect(tree.plugins.count).toBe(3);
  });
});

describe('buildDrawerTree — tags and favourites', () => {
  const patches = [
    patch({ id: 'clean', category: 'Live' }),
    patch({ id: 'lead' }),
    patch({ id: 'crunch' }),
  ];
  const tags: Partial<DrawerTagState> = {
    patchTags: { lead: ['Live', 'Solo'] },
    favoritePatches: ['crunch', 'lead'],
  };

  it('narrows to the items carrying any chosen tag, flat and A–Z', () => {
    const tree = build({ patches, tags, filter: { tags: ['Solo'] } });
    expect(tree.flat).toBe(true);
    expect(tree.patches.headings).toHaveLength(1);
    expect(tree.patches.headings[0].label).toBe('');
    expect(ids(tree.patches)).toEqual(['lead']);
    const both = build({
      patches: [...patches, patch({ id: 'studio', category: 'Studio' })],
      tags,
      filter: { tags: ['Solo', 'Studio'] },
    });
    expect(ids(both.patches)).toEqual(['lead', 'studio']);
  });

  it('offers chips with what each would leave', () => {
    const chips = build({ patches, tags }).patches.chips;
    expect(chips).toEqual([
      { tag: 'Live', count: 2, selected: false },
      { tag: 'Solo', count: 1, selected: false },
    ]);
  });

  it('hides no chip when one is chosen: a tag counts what carries it', () => {
    const chips = build({ patches, tags, filter: { tags: ['Solo'] } }).patches.chips;
    expect(chips).toEqual([
      { tag: 'Live', count: 2, selected: false },
      { tag: 'Solo', count: 1, selected: true },
    ]);
  });

  it('keeps a chosen chip nothing carries, so it can be unchosen', () => {
    const none = build({ patches: [patch({ id: 'x' })], filter: { tags: ['Gone'] } });
    expect(none.patches.chips).toEqual([]);
    const kept = build({ patches, tags, filter: { tags: ['Live'] } });
    expect(kept.patches.chips.find((c) => c.tag === 'Live')?.selected).toBe(true);
  });

  it('gathers the starred patches and plugins into one A–Z list', () => {
    const tree = build({
      patches,
      plugins: [
        { id: 'p', name: 'Comp' },
        { id: 'q', name: 'Verb' },
      ],
      tags: { ...tags, favoritePlugins: ['vst3/Comp'] },
    });
    expect(tree.favorites.items.map((i) => `${i.kind}:${i.id}`)).toEqual([
      'plugin:p',
      'patch:crunch',
      'patch:lead',
    ]);
    expect(tree.favorites.total).toBe(3);
  });

  it('orders Favourites as chosen, before the search narrows them', () => {
    const input = {
      patches,
      plugins: [{ id: 'p', name: 'Comp' }],
      tags: {
        ...tags,
        favoritePlugins: ['vst3/Comp'],
        favoriteOrder: ['patch:lead', 'plugin:vst3/Comp', 'patch:crunch'],
      },
    };
    const recent = build({ ...input, favoritesSort: 'starred' });
    expect(recent.favorites.items.map((i) => i.id)).toEqual(['crunch', 'p', 'lead']);
    const searched = build({ ...input, favoritesSort: 'starred', filter: { query: 'comp' } });
    expect(searched.favorites.items.map((i) => i.id)).toEqual(['p']);
    expect(searched.favorites.keys).toEqual(['patch:crunch', 'plugin:vst3/Comp', 'patch:lead']);
  });

  it('lists two copies of one plugin once', () => {
    const tree = build({
      plugins: [
        { id: 'p1', name: 'Comp' },
        { id: 'p2', name: 'Comp' },
      ],
      tags: { favoritePlugins: ['vst3/Comp'] },
    });
    expect(tree.favorites.items.map((i) => i.id)).toEqual(['p1']);
  });

  it('narrows Favourites by the search and format, never by a tab’s chosen tags', () => {
    const tree = build({
      patches,
      plugins: [{ id: 'p', name: 'Lead box', format: 'legacy' }],
      tags: { ...tags, favoritePlugins: ['legacy/Lead box'] },
      filter: { query: 'lead', tags: ['Live'] },
    });
    expect(tree.favorites.items.map((i) => i.id)).toEqual(['lead', 'p']);
    expect(tree.favorites.total).toBe(3);
    const vst3 = build({
      patches,
      plugins: [{ id: 'p', name: 'Lead box', format: 'legacy' }],
      tags: { ...tags, favoritePlugins: ['legacy/Lead box'] },
      filter: { format: 'vst3' },
    });
    expect(vst3.favorites.items.map((i) => i.id)).toEqual(['crunch', 'lead']);
  });

  it('keeps each tab’s chosen tags to itself', () => {
    const tree = build({
      patches,
      plugins: [
        { id: 'p', name: 'Verb' },
        { id: 'q', name: 'Comp' },
      ],
      tags: { ...tags, pluginTags: { 'vst3/Verb': ['Live'] } },
      filter: { pluginTags: ['Live'] },
    });
    expect(ids(tree.plugins)).toEqual(['p']);
    expect(ids(tree.patches)).toEqual(['clean', 'crunch', 'lead']);
    expect(tree.patches.chips.find((c) => c.tag === 'Live')?.selected).toBe(false);
  });

  it('counts each bar on its own', () => {
    const tree = build({
      patches,
      plugins: [{ id: 'p', name: 'Verb' }],
      tags: { ...tags, pluginTags: { 'vst3/Verb': ['Ambient'] } },
    });
    expect(tree.plugins.chips.map((c) => c.tag)).toEqual(['Ambient']);
    expect(tree.patches.chips.map((c) => c.tag)).toEqual(['Live', 'Solo']);
  });
});

describe('buildDrawerTree — maker tags', () => {
  const plugins: PluginInfo[] = [
    { id: 'n1', name: 'Archetype A', manufacturer: 'Neural DSP' },
    { id: 'n2', name: 'Archetype B', manufacturer: ' Neural DSP ' },
    { id: 'a1', name: 'Comp', manufacturer: 'Airwindows' },
    { id: 'a2', name: 'Verb', manufacturer: 'Airwindows' },
    { id: 's1', name: 'Solo', manufacturer: 'Lonely Audio' },
    { id: 'u1', name: 'Nameless' },
  ];

  it('chips every maker with two plugins or more, A–Z after the user’s tags', () => {
    const tree = build({ plugins, tags: { pluginTags: { 'vst3/Comp': ['Dynamics'] } } });
    expect(tree.plugins.chips).toEqual([
      { tag: 'Dynamics', count: 1, selected: false },
      { tag: 'Airwindows', count: 2, selected: false, auto: true },
      { tag: 'Neural DSP', count: 2, selected: false, auto: true },
    ]);
  });

  it('narrows to a maker like any tag, and to several makers at once', () => {
    expect(ids(build({ plugins, filter: { pluginTags: ['Airwindows'] } }).plugins)).toEqual([
      'a1',
      'a2',
    ]);
    const both = build({ plugins, filter: { pluginTags: ['Airwindows', 'Neural DSP'] } });
    expect(ids(both.plugins)).toEqual(['n1', 'n2', 'a1', 'a2']);
    expect(both.plugins.chips.map((c) => [c.tag, c.count, c.selected])).toEqual([
      ['Airwindows', 2, true],
      ['Neural DSP', 2, true],
    ]);
  });

  it('shows a user tag of the same name once, as the user’s', () => {
    const tree = build({ plugins, tags: { pluginTags: { 'vst3/Solo': ['Airwindows'] } } });
    const chips = tree.plugins.chips.filter((c) => c.tag === 'Airwindows');
    expect(chips).toEqual([{ tag: 'Airwindows', count: 3, selected: false }]);
  });

  it('puts no maker on a patch', () => {
    const patches = [patch({ id: 'p' })];
    expect(build({ patches, plugins }).patches.chips).toEqual([]);
  });
});

describe('buildDrawerTree — the search', () => {
  const patches = [
    patch({ id: 'a', name: 'Bright', pluginName: 'Neural' }),
    patch({ id: 'b', name: 'Dark', displayName: 'Midnight' }),
  ];

  it('matches a patch on its name, display name, plugin and tags', () => {
    expect(ids(build({ patches, filter: { query: 'bri' } }).patches)).toEqual(['a']);
    expect(ids(build({ patches, filter: { query: 'midn' } }).patches)).toEqual(['b']);
    expect(ids(build({ patches, filter: { query: 'neural' } }).patches)).toEqual(['a']);
    expect(
      ids(
        build({ patches, tags: { patchTags: { b: ['Doom'] } }, filter: { query: 'doom' } }).patches,
      ),
    ).toEqual(['b']);
  });

  it('flattens, and ignores surrounding whitespace', () => {
    const tree = build({ patches, filter: { query: '  dark ' } });
    expect(tree.flat).toBe(true);
    expect(ids(tree.patches)).toEqual(['b']);
  });

  it('leaves nothing standing when it matches nothing, but keeps the total', () => {
    const tree = build({ patches, filter: { query: 'zzz' } });
    expect(tree.patches.headings).toEqual([]);
    expect(tree.patches.total).toBe(2);
  });
});

describe('buildDrawerTree — plugin format', () => {
  const amp: PluginInfo = { id: 'VST3-Amp', name: 'Amp', manufacturer: 'A', format: 'vst3' };
  const old: PluginInfo = {
    id: 'VST-SoulForce',
    name: 'SoulForce',
    manufacturer: 'B',
    format: 'legacy',
  };
  const unmarked: PluginInfo = { id: 'VST3-Verb', name: 'Verb', manufacturer: 'A' };
  const names = (tree: DrawerTree) =>
    tree.plugins.headings.flatMap((h) => h.items.map((p) => p.name)).sort();

  it('shows every format by default', () => {
    expect(names(build({ plugins: [amp, old, unmarked] }))).toEqual(['Amp', 'SoulForce', 'Verb']);
  });

  it('narrows to one format, reading an unmarked plugin as VST3', () => {
    expect(names(build({ plugins: [amp, old, unmarked], filter: { format: 'vst3' } }))).toEqual([
      'Amp',
      'Verb',
    ]);
    expect(names(build({ plugins: [amp, old, unmarked], filter: { format: 'legacy' } }))).toEqual([
      'SoulForce',
    ]);
  });

  it('leaves patches alone, and keeps the headings — a format is not a filter that flattens', () => {
    const tree = build({
      patches: [patch({ id: 'p1' })],
      plugins: [amp, old],
      filter: { format: 'legacy' },
    });
    expect(ids(tree.patches)).toEqual(['p1']);
    expect(tree.flat).toBe(false);
  });

  it('lets the search match the file type as a whole word', () => {
    expect(names(build({ plugins: [amp, old, unmarked], filter: { query: '.so' } }))).toEqual([
      'SoulForce',
    ]);
    expect(names(build({ plugins: [amp, old, unmarked], filter: { query: 'vst3' } }))).toEqual([
      'Amp',
      'Verb',
    ]);
    expect(names(build({ plugins: [amp, old, unmarked], filter: { query: 's' } }))).toEqual([
      'SoulForce',
    ]);
  });

  it('knows when both formats are present', () => {
    expect(hasBothFormats([amp, unmarked])).toBe(false);
    expect(hasBothFormats([old])).toBe(false);
    expect(hasBothFormats([amp, old])).toBe(true);
  });
});

describe('the open bar', () => {
  it('opens Patches until the user chooses, or Plugins when there are none', () => {
    expect(resolveOpenBar(null, build({ patches: [patch({ id: 'a' })] }))).toBe('patches');
    expect(resolveOpenBar(null, build({ plugins: [{ id: 'p', name: 'P' }] }))).toBe('plugins');
  });

  it('keeps what the user chose', () => {
    const tree = build({ patches: [patch({ id: 'a' })] });
    expect(resolveOpenBar('plugins', tree)).toBe('plugins');
  });

  it('opens Favourites only while something is starred', () => {
    const starred = build({ patches: [patch({ id: 'a' })], tags: { favoritePatches: ['a'] } });
    expect(resolveOpenBar('favorites', starred)).toBe('favorites');
    const none = build({ patches: [patch({ id: 'a' })] });
    expect(resolveOpenBar('favorites', none)).toBe('patches');
  });

  it('finds the bar holding an id, for a reveal', () => {
    const tree = build({ patches: [patch({ id: 'a' })], plugins: [{ id: 'p', name: 'P' }] });
    expect(barWith(tree, new Set(['p']))).toBe('plugins');
    expect(barWith(tree, new Set(['a', 'p']))).toBe('patches');
    expect(barWith(tree, new Set(['zzz']))).toBe(undefined);
  });
});

describe('what a long bar draws', () => {
  const heading = (key: string, count: number): DrawerHeading<string> => ({
    key,
    label: key,
    items: Array.from({ length: count }, (_, i) => `${key}${i}`),
  });
  const bar = [heading('a', 3), heading('b', 4), heading('c', 2)];

  it('draws whole headings while they fit, with the same item arrays', () => {
    const { headings, more } = drawnHeadings(bar, 100);
    expect(headings.map((h) => h.items)).toEqual(bar.map((h) => h.items));
    expect(headings[0].items).toBe(bar[0].items);
    expect(more).toBe(false);
  });

  it('cuts the heading the limit falls in, and draws none after it', () => {
    const { headings, more } = drawnHeadings(bar, 5);
    expect(headings.map((h) => h.items)).toEqual([
      ['a0', 'a1', 'a2'],
      ['b0', 'b1'],
    ]);
    // The heading still counts what is filed under it.
    expect(headings[1].heading.items).toHaveLength(4);
    expect(more).toBe(true);
  });

  it('says more is left when the limit ends exactly on a heading', () => {
    expect(drawnHeadings(bar, 7)).toMatchObject({ more: true });
    expect(drawnHeadings(bar, 7).headings).toHaveLength(2);
    expect(drawnHeadings(bar, 9)).toMatchObject({ more: false });
  });

  it('draws nothing of an empty bar', () => {
    expect(drawnHeadings([], 10)).toEqual({ headings: [], more: false });
  });
});

describe('how far a reveal has to draw', () => {
  const heading = (key: string, ids: string[]): DrawerHeading<{ id: string }> => ({
    key,
    label: key,
    items: ids.map((id) => ({ id })),
  });
  const bar = [heading('a', ['a0', 'a1']), heading('b', ['b0', 'b1', 'b2'])];

  it('counts through the last of the ids, across headings', () => {
    expect(drawnThrough(bar, new Set(['a1']))).toBe(2);
    expect(drawnThrough(bar, new Set(['a0', 'b1']))).toBe(4);
  });

  it('is 0 for ids the bar does not hold', () => {
    expect(drawnThrough(bar, new Set(['zzz']))).toBe(0);
  });
});
