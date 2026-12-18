import { describe, expect, it } from 'vitest';
import {
  barWith,
  buildDrawerTree,
  hasBothFormats,
  NO_FILTER,
  resolveOpenBar,
  type DrawerBar,
  type DrawerFilter,
  type DrawerTree,
} from './drawerTree';
import { EMPTY_TAG_STATE, type DrawerTagState } from '../../lib/engine/drawerTags';
import type { CataloguePackage } from '../../lib/engine/catalogue';
import type { Patch, PluginInfo } from '../../lib/engine/types';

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
  filter?: Partial<DrawerFilter>;
}): DrawerTree =>
  buildDrawerTree({
    patches: input.patches ?? [],
    plugins: input.plugins ?? [],
    packages: input.packages ?? [],
    tagState: { ...EMPTY_TAG_STATE, ...input.tags },
    filter: { ...NO_FILTER, ...input.filter },
    legacyExtension: '.so',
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

  it('narrows to the items carrying every chosen tag, flat and A–Z', () => {
    const tree = build({ patches, tags, filter: { tags: ['Live'] } });
    expect(tree.flat).toBe(true);
    expect(tree.patches.headings).toHaveLength(1);
    expect(tree.patches.headings[0].label).toBe('');
    expect(ids(tree.patches)).toEqual(['clean', 'lead']);
    expect(ids(build({ patches, tags, filter: { tags: ['Live', 'Solo'] } }).patches)).toEqual([
      'lead',
    ]);
  });

  it('narrows to favourites, alone or with a tag', () => {
    expect(ids(build({ patches, tags, filter: { favorites: true } }).patches)).toEqual([
      'crunch',
      'lead',
    ]);
    expect(
      ids(build({ patches, tags, filter: { favorites: true, tags: ['Live'] } }).patches),
    ).toEqual(['lead']);
  });

  it('offers chips with what each would leave, Favourites first', () => {
    const chips = build({ patches, tags }).patches.chips;
    expect(chips).toEqual([
      { tag: null, count: 2, selected: false },
      { tag: 'Live', count: 2, selected: false },
      { tag: 'Solo', count: 1, selected: false },
    ]);
  });

  it('counts chips within what is already chosen, keeping a chosen one at zero', () => {
    const chips = build({ patches, tags, filter: { tags: ['Solo'] } }).patches.chips;
    expect(chips).toEqual([
      { tag: null, count: 1, selected: false },
      { tag: 'Live', count: 1, selected: false },
      { tag: 'Solo', count: 1, selected: true },
    ]);
    const none = build({ patches: [patch({ id: 'x' })], filter: { tags: ['Gone'] } });
    expect(none.patches.chips).toEqual([]);
  });

  it('counts each bar on its own', () => {
    const tree = build({
      patches,
      plugins: [{ id: 'p', name: 'Verb' }],
      tags: { ...tags, pluginTags: { 'vst3/Verb': ['Ambient'] } },
    });
    expect(tree.plugins.chips.map((c) => c.tag)).toEqual(['Ambient']);
    expect(tree.patches.chips.map((c) => c.tag)).toEqual([null, 'Live', 'Solo']);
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

  it('finds the bar holding an id, for a reveal', () => {
    const tree = build({ patches: [patch({ id: 'a' })], plugins: [{ id: 'p', name: 'P' }] });
    expect(barWith(tree, new Set(['p']))).toBe('plugins');
    expect(barWith(tree, new Set(['a', 'p']))).toBe('patches');
    expect(barWith(tree, new Set(['zzz']))).toBe(undefined);
  });
});
