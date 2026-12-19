import { describe, expect, it } from 'vitest';
import { tagMenuRows } from './tagMenu';

const base = {
  allTags: ['Clean', 'Crunch', 'Live set'],
  carried: ['Crunch'],
  favorite: true,
  counts: new Map([
    ['Clean', 3],
    ['Crunch', 2],
    ['Live set', 1],
  ]),
};

describe('tagMenuRows', () => {
  it('leads with Favourites and lists every tag when nothing is typed', () => {
    expect(tagMenuRows({ ...base, query: '' })).toEqual([
      { kind: 'favourite', on: true },
      { kind: 'tag', tag: 'Clean', on: false, count: 3 },
      { kind: 'tag', tag: 'Crunch', on: true, count: 2 },
      { kind: 'tag', tag: 'Live set', on: false, count: 1 },
    ]);
  });

  it('narrows to tags containing the text, in any case, without Favourites', () => {
    expect(
      tagMenuRows({ ...base, query: 'CR' }).map((r) => r.kind + ':' + ('tag' in r ? r.tag : '')),
    ).toEqual(['tag:Crunch', 'create:CR']);
  });

  it('offers no create row when a tag already has that name in another case', () => {
    expect(tagMenuRows({ ...base, query: 'live SET' })).toEqual([
      { kind: 'tag', tag: 'Live set', on: false, count: 1 },
    ]);
  });

  it('creates the cleaned spelling of what was typed', () => {
    expect(tagMenuRows({ ...base, query: '  high   gain ' })).toEqual([
      { kind: 'create', tag: 'high gain' },
    ]);
  });

  it('treats a query of spaces as nothing typed', () => {
    expect(tagMenuRows({ ...base, query: '   ' })[0]).toEqual({ kind: 'favourite', on: true });
  });
});
