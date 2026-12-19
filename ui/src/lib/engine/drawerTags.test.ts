import { describe, expect, it } from 'vitest';
import {
  addTag,
  canonicalTag,
  cleanTag,
  deleteTag,
  EMPTY_TAG_STATE,
  favoriteKey,
  isFavorite,
  moveFavorite,
  normalizeTagMap,
  orderFavorites,
  patchTags,
  pluginTagKey,
  pluginTags,
  removeTag,
  renameTag,
  setFavorite,
  tagNames,
  type DrawerTagState,
  type TagSubject,
} from './drawerTags';

const state = (over: Partial<DrawerTagState> = {}): DrawerTagState => ({
  ...EMPTY_TAG_STATE,
  ...over,
});
const apply = (s: DrawerTagState, change: Partial<DrawerTagState>) => ({ ...s, ...change });

const patchSubject = (id: string, category?: string): TagSubject => ({
  kind: 'patch',
  patch: { id, category },
});
const pluginSubject = (name: string, format?: 'vst3' | 'legacy'): TagSubject => ({
  kind: 'plugin',
  plugin: { name, format },
});

describe('categories become tags', () => {
  it('reads a patch with no entry as tagged with its category, as the drawer printed it', () => {
    expect(patchTags({ id: 'a', category: 'Live' }, state())).toEqual(['Live']);
    expect(patchTags({ id: 'a', category: 'Live/Clean' }, state())).toEqual(['Live / Clean']);
    expect(patchTags({ id: 'a', category: 'Old · Style' }, state())).toEqual(['Old / Style']);
    expect(patchTags({ id: 'a', category: ' / ' }, state())).toEqual([]);
    expect(patchTags({ id: 'a' }, state())).toEqual([]);
  });

  it('lets an entry win over the category, an empty one included', () => {
    expect(patchTags({ id: 'a', category: 'Live' }, state({ patchTags: { a: [] } }))).toEqual([]);
    expect(patchTags({ id: 'a', category: 'Live' }, state({ patchTags: { a: ['X'] } }))).toEqual([
      'X',
    ]);
  });
});

describe('editing one item', () => {
  it('adds and removes a patch tag, keeping its category until then', () => {
    let s = state();
    const subject = patchSubject('a', 'Live');
    s = apply(s, addTag(subject, 'Solo', s, []));
    expect(s.patchTags.a).toEqual(['Live', 'Solo']);
    s = apply(s, removeTag(subject, 'Live', s));
    s = apply(s, removeTag(subject, 'Solo', s));
    // Stored empty, so the old category does not come back.
    expect(s.patchTags.a).toEqual([]);
    expect(patchTags({ id: 'a', category: 'Live' }, s)).toEqual([]);
  });

  it('joins a typed tag to an existing one that differs only in case', () => {
    expect(canonicalTag('  live  ', ['Live'])).toBe('Live');
    const s = state();
    expect(addTag(patchSubject('a'), 'live', s, ['Live'])).toEqual({ patchTags: { a: ['Live'] } });
  });

  it('ignores an empty tag or one already there', () => {
    const s = state({ patchTags: { a: ['X'] } });
    expect(addTag(patchSubject('a'), '   ', s, [])).toEqual({});
    expect(addTag(patchSubject('a'), 'X', s, ['X'])).toEqual({});
  });

  it('keys a plugin by format and name, dropping its entry when it has no tags left', () => {
    let s = state();
    const verb = pluginSubject('Verb');
    s = apply(s, addTag(verb, 'Ambient', s, []));
    expect(s.pluginTags).toEqual({ 'vst3/Verb': ['Ambient'] });
    expect(pluginTags({ name: 'Verb', format: 'legacy' }, s)).toEqual([]);
    s = apply(s, removeTag(verb, 'Ambient', s));
    expect(s.pluginTags).toEqual({});
  });

  it('stars and unstars either kind', () => {
    let s = state();
    s = apply(s, setFavorite(patchSubject('a'), true, s));
    s = apply(s, setFavorite(patchSubject('a'), true, s));
    s = apply(s, setFavorite(pluginSubject('Amp', 'legacy'), true, s));
    expect(s.favoritePatches).toEqual(['a']);
    expect(s.favoritePlugins).toEqual([pluginTagKey({ name: 'Amp', format: 'legacy' })]);
    expect(isFavorite(pluginSubject('Amp', 'legacy'), s)).toBe(true);
    expect(isFavorite(pluginSubject('Amp'), s)).toBe(false);
    s = apply(s, setFavorite(patchSubject('a'), false, s));
    expect(s.favoritePatches).toEqual([]);
  });
});

describe('the order of favourites', () => {
  it('records the order starred across both kinds, and forgets an unstarred one', () => {
    let s = state({ favoriteCustomOrder: ['patch:a', 'plugin:vst3/Amp'] });
    s = apply(s, setFavorite(patchSubject('a'), true, s));
    s = apply(s, setFavorite(pluginSubject('Amp'), true, s));
    s = apply(s, setFavorite(patchSubject('b'), true, s));
    expect(s.favoriteOrder).toEqual(['patch:a', 'plugin:vst3/Amp', 'patch:b']);
    s = apply(s, setFavorite(pluginSubject('Amp'), false, s));
    expect(s.favoriteOrder).toEqual(['patch:a', 'patch:b']);
    expect(s.favoriteCustomOrder).toEqual(['patch:a']);
    expect(favoriteKey(pluginSubject('Amp', 'legacy'))).toBe('plugin:legacy/Amp');
  });

  const keys = ['patch:b', 'plugin:vst3/Amp', 'patch:a', 'patch:old'];
  const names = ['Bright', 'Amp', 'Clean', 'Zed'];
  const order = {
    favoriteOrder: ['patch:a', 'plugin:vst3/Amp', 'patch:b'],
    favoriteCustomOrder: [],
  };

  it('sorts A–Z by default', () => {
    expect(orderFavorites(keys, names, 'name', order)).toEqual([
      'plugin:vst3/Amp',
      'patch:b',
      'patch:a',
      'patch:old',
    ]);
  });

  it('puts the most recently starred first, and the unrecorded ones last', () => {
    expect(orderFavorites(keys, names, 'starred', order)).toEqual([
      'patch:b',
      'plugin:vst3/Amp',
      'patch:a',
      'patch:old',
    ]);
  });

  it('keeps the dragged order and lets the rest follow in the order starred', () => {
    const custom = { ...order, favoriteCustomOrder: ['patch:b', 'gone', 'patch:old'] };
    expect(orderFavorites(keys, names, 'custom', custom)).toEqual([
      'patch:b',
      'patch:old',
      'patch:a',
      'plugin:vst3/Amp',
    ]);
  });

  it('moves one key beside another and leaves the rest alone', () => {
    const all = ['a', 'b', 'c', 'd'];
    expect(moveFavorite(all, 'd', 'b', false)).toEqual(['a', 'd', 'b', 'c']);
    expect(moveFavorite(all, 'a', 'c', true)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveFavorite(all, 'b', 'b', true)).toEqual(all);
    expect(moveFavorite(all, 'b', 'nowhere', true)).toEqual(all);
  });
});

describe('editing a tag on one kind', () => {
  const patches = [{ id: 'a', category: 'Live' }, { id: 'b' }, { id: 'c', category: 'Studio' }];
  const plugins = [{ name: 'Verb' }];
  const s = state({
    patchTags: { b: ['Live', 'Solo'] },
    pluginTags: { 'vst3/Verb': ['Live'] },
  });

  it('lists the tags in use, most used first', () => {
    expect(tagNames(patches, plugins, s)).toEqual(['Live', 'Solo', 'Studio']);
  });

  it('renames across patches and their categories, leaving plugins alone', () => {
    const next = apply(s, renameTag('patch', 'Live', 'Stage', patches, plugins, s));
    expect(patchTags(patches[0], next)).toEqual(['Stage']);
    expect(next.patchTags.b).toEqual(['Stage', 'Solo']);
    expect(next.pluginTags['vst3/Verb']).toEqual(['Live']);
    expect(patchTags(patches[2], next)).toEqual(['Studio']);
  });

  it('renames across plugins, leaving patches alone', () => {
    const next = apply(s, renameTag('plugin', 'Live', 'Room', patches, plugins, s));
    expect(next.pluginTags['vst3/Verb']).toEqual(['Room']);
    expect(next.patchTags.b).toEqual(['Live', 'Solo']);
  });

  it('merges when renamed onto a tag of the same kind, in its spelling', () => {
    const next = apply(s, renameTag('patch', 'Solo', 'live', patches, plugins, s));
    expect(next.patchTags.b).toEqual(['Live']);
    // Only the plugins' own tags count for a plugin rename's spelling.
    const other = apply(s, renameTag('plugin', 'Live', 'solo', patches, plugins, s));
    expect(other.pluginTags['vst3/Verb']).toEqual(['solo']);
  });

  it('ignores an empty or unchanged name', () => {
    expect(renameTag('patch', 'Live', '  ', patches, plugins, s)).toEqual({});
    expect(renameTag('patch', 'Live', 'Live', patches, plugins, s)).toEqual({});
  });

  it('deletes on one kind only', () => {
    const next = apply(s, deleteTag('patch', 'Live', patches, s));
    expect(tagNames(patches, [], next)).toEqual(['Solo', 'Studio']);
    expect(next.pluginTags).toEqual({ 'vst3/Verb': ['Live'] });
    const gone = apply(s, deleteTag('plugin', 'Live', patches, s));
    expect(gone.pluginTags).toEqual({});
    expect(gone.patchTags.b).toEqual(['Live', 'Solo']);
  });
});

describe('stored tags', () => {
  it('cleans what it reads', () => {
    expect(cleanTag('  a   b ')).toBe('a b');
    expect(normalizeTagMap({ a: [' X ', 'X', 3, ''], b: 'nope', '': ['Y'], c: [] })).toEqual({
      a: ['X'],
      c: [],
    });
    expect(normalizeTagMap(null)).toEqual({});
    expect(normalizeTagMap([])).toEqual({});
  });
});
