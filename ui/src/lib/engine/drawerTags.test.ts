import { describe, expect, it } from 'vitest';
import {
  addTag,
  canonicalTag,
  cleanTag,
  deleteTag,
  EMPTY_TAG_STATE,
  isFavorite,
  normalizeTagMap,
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

describe('editing a tag everywhere', () => {
  const patches = [{ id: 'a', category: 'Live' }, { id: 'b' }, { id: 'c', category: 'Studio' }];
  const plugins = [{ name: 'Verb' }];
  const s = state({
    patchTags: { b: ['Live', 'Solo'] },
    pluginTags: { 'vst3/Verb': ['Live'] },
  });

  it('lists the tags in use, most used first', () => {
    expect(tagNames(patches, plugins, s)).toEqual(['Live', 'Solo', 'Studio']);
  });

  it('renames across patches, categories and plugins', () => {
    const next = apply(s, renameTag('Live', 'Stage', patches, plugins, s));
    expect(patchTags(patches[0], next)).toEqual(['Stage']);
    expect(next.patchTags.b).toEqual(['Stage', 'Solo']);
    expect(next.pluginTags['vst3/Verb']).toEqual(['Stage']);
    expect(patchTags(patches[2], next)).toEqual(['Studio']);
  });

  it('merges when renamed onto a tag that exists, in its spelling', () => {
    const next = apply(s, renameTag('Solo', 'live', patches, plugins, s));
    expect(next.patchTags.b).toEqual(['Live']);
  });

  it('ignores an empty or unchanged name', () => {
    expect(renameTag('Live', '  ', patches, plugins, s)).toEqual({});
    expect(renameTag('Live', 'Live', patches, plugins, s)).toEqual({});
  });

  it('deletes everywhere', () => {
    const next = apply(s, deleteTag('Live', patches, s));
    expect(tagNames(patches, plugins, next)).toEqual(['Solo', 'Studio']);
    expect(next.pluginTags).toEqual({});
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
