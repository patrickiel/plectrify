import { describe, expect, it } from 'vitest';
import {
  MY_PATCHES_HEADING,
  patchGroups,
  patchHeading,
  UNKNOWN_MAKER,
  groupPluginsByMaker,
  packageDrawerItems,
  packageIdForPatch,
} from './drawerGroups';
import type { CataloguePackage } from './catalogue';
import type { Patch, PluginInfo } from './types';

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

const plugin = (over: Partial<PluginInfo> & { id: string }): PluginInfo => ({
  name: over.id,
  ...over,
});

describe('packageDrawerItems', () => {
  it('finds the plugins a package registered', () => {
    const items = packageDrawerItems(
      'surge-xt',
      [],
      [
        plugin({ id: 'p1', packageId: 'surge-xt' }),
        plugin({ id: 'p2', packageId: 'surge-xt' }),
        plugin({ id: 'p3', packageId: 'zam-plugins' }),
        plugin({ id: 'p4' }),
      ],
    );
    expect(items).toEqual({ patchIds: [], pluginIds: ['p1', 'p2'] });
  });

  it('finds a pack patch by its folder name, exactly or prefixed', () => {
    const items = packageDrawerItems(
      'amalgam-jtm45',
      [
        patch({ id: 'amalgam-jtm45', readOnly: true }),
        patch({ id: 'amalgam-jtm45_clean', readOnly: true }),
        patch({ id: 'amalgam-plexi', readOnly: true }),
      ],
      [],
    );
    expect(items.patchIds).toEqual(['amalgam-jtm45', 'amalgam-jtm45_clean']);
  });

  it("leaves the user's own patches alone, whatever they are called", () => {
    const items = packageDrawerItems('amalgam-jtm45', [patch({ id: 'amalgam-jtm45_mine' })], []);
    expect(items.patchIds).toEqual([]);
  });

  it('reports nothing for a package the drawer cannot show', () => {
    const items = packageDrawerItems(
      'cab-irs',
      [patch({ id: 'mine' })],
      [plugin({ id: 'p1', packageId: 'surge-xt' })],
    );
    expect(items).toEqual({ patchIds: [], pluginIds: [] });
  });
});

describe('packageIdForPatch', () => {
  const packs = [
    pkg({ id: 'amalgam-jtm45' }),
    pkg({ id: 'dragonfly-reverb-patches' }),
    pkg({ id: 'dragonfly-reverb', kind: 'plugin' }),
  ];

  it('names the package a pack patch was installed with', () => {
    expect(packageIdForPatch(patch({ id: 'amalgam-jtm45', readOnly: true }), packs)).toBe(
      'amalgam-jtm45',
    );
  });

  it('joins a multi-patch pack by its folder prefix', () => {
    const p = patch({ id: 'dragonfly-reverb-patches_hall', readOnly: true });
    expect(packageIdForPatch(p, packs)).toBe('dragonfly-reverb-patches');
  });

  it('does not let a shorter package id claim a longer one’s patch', () => {
    // 'dragonfly-reverb' is a prefix of the pack's id but not of a patch
    // folder: the join is on '<id>_', so only the patches package matches.
    const p = patch({ id: 'dragonfly-reverb-patches_hall', readOnly: true });
    expect(packageIdForPatch(p, packs)).not.toBe('dragonfly-reverb');
  });

  it('claims nothing for a patch the user saved themselves', () => {
    // Same id as a package, deliberately: a patch of the user's own is theirs
    // however its file happens to be named, so the badge is not offered.
    expect(packageIdForPatch(patch({ id: 'amalgam-jtm45' }), packs)).toBeUndefined();
  });

  it('is undefined for a pack whose package the catalogue no longer lists', () => {
    expect(
      packageIdForPatch(patch({ id: 'withdrawn-pack', readOnly: true }), packs),
    ).toBeUndefined();
  });
});

describe('patchHeading', () => {
  const tone = {
    toneId: 1,
    modelId: 2,
    title: 't',
    format: 'nam',
    file: 'f',
    creator: { username: 'u' },
  };

  it('puts a TONE3000 download under its gear', () => {
    expect(patchHeading(patch({ id: 'a', tone3000: { ...tone, gear: 'amp-cab' } }), [])).toEqual({
      key: 'tone3000:Amp + Cab',
      kind: 'tone3000',
      label: 'TONE3000 · Amp + Cab',
      detail: 'Amp + Cab',
    });
  });

  it('puts a pack patch under its package, exact id before prefix', () => {
    const packages = [
      pkg({ id: 'amalgam', name: 'Amalgam' }),
      pkg({ id: 'amalgam_jtm', name: 'JTM' }),
    ];
    expect(patchHeading(patch({ id: 'amalgam_jtm', readOnly: true }), packages).label).toBe(
      'Pack · JTM',
    );
    expect(patchHeading(patch({ id: 'amalgam_x', readOnly: true }), packages).label).toBe(
      'Pack · Amalgam',
    );
    expect(patchHeading(patch({ id: 'other', readOnly: true }), packages).label).toBe('Packs');
  });

  it('puts everything else under My patches, whatever its category says', () => {
    expect(patchHeading(patch({ id: 'a', category: 'Amps' }), []).label).toBe(MY_PATCHES_HEADING);
    // A user's patch whose id happens to match a package is still theirs.
    expect(patchHeading(patch({ id: 'amalgam' }), [pkg({ id: 'amalgam' })]).kind).toBe('mine');
  });
});

describe('patchGroups', () => {
  it('orders mine, TONE3000, packs, each run A–Z, and sorts within by name', () => {
    const tone = {
      toneId: 1,
      modelId: 2,
      title: 't',
      format: 'nam',
      file: 'f',
      creator: { username: 'u' },
    };
    const groups = patchGroups(
      [
        patch({ id: 'z', readOnly: true }),
        patch({ id: 'y', readOnly: true }),
        patch({ id: 'p', tone3000: { ...tone, gear: 'pedal' } }),
        patch({ id: 'b' }),
        patch({ id: 'a' }),
        patch({ id: 'c', tone3000: { ...tone, gear: 'amp' } }),
      ],
      [pkg({ id: 'z', name: 'Alpha' }), pkg({ id: 'y', name: 'Beta' })],
    );
    expect(groups.map((g) => [g.label, g.patches.map((p) => p.id)])).toEqual([
      ['My patches', ['a', 'b']],
      ['TONE3000 · Amp', ['c']],
      ['TONE3000 · Pedal', ['p']],
      ['Pack · Alpha', ['z']],
      ['Pack · Beta', ['y']],
    ]);
  });

  it('keeps a pack’s authored order ahead of names', () => {
    const groups = patchGroups(
      [patch({ id: 'a', readOnly: true }), patch({ id: 'b', readOnly: true, order: 1 })],
      [],
    );
    expect(groups[0].patches.map((p) => p.id)).toEqual(['b', 'a']);
  });
});

describe('groupPluginsByMaker', () => {
  it('buckets vendors A→Z with entries name-sorted', () => {
    const groups = groupPluginsByMaker([
      plugin({ id: 'b', name: 'Zeta', manufacturer: 'Valhalla' }),
      plugin({ id: 'a', name: 'Alpha', manufacturer: 'Valhalla' }),
      plugin({ id: 'c', name: 'Hall', manufacturer: 'Dragonfly' }),
      plugin({ id: 'd', name: 'Room', manufacturer: 'Dragonfly' }),
    ]);
    expect(groups.map(([maker]) => maker)).toEqual(['Dragonfly', 'Valhalla']);
    expect(groups[1][1].map((p) => p.name)).toEqual(['Alpha', 'Zeta']);
  });

  it('merges single-plugin vendors and the vendorless into a trailing catch-all', () => {
    const groups = groupPluginsByMaker([
      plugin({ id: 'a', name: 'Solo', manufacturer: 'One Hit' }),
      plugin({ id: 'b', name: 'Anon' }),
      plugin({ id: 'c', name: 'Hall', manufacturer: 'Dragonfly' }),
      plugin({ id: 'd', name: 'Room', manufacturer: 'Dragonfly' }),
    ]);
    expect(groups.map(([maker]) => maker)).toEqual(['Dragonfly', UNKNOWN_MAKER]);
    expect(groups[1][1].map((p) => p.name)).toEqual(['Anon', 'Solo']);
  });

  it('treats a whitespace manufacturer as none', () => {
    const groups = groupPluginsByMaker([plugin({ id: 'a', name: 'Anon', manufacturer: '  ' })]);
    expect(groups).toEqual([[UNKNOWN_MAKER, [expect.objectContaining({ name: 'Anon' })]]]);
  });
});
