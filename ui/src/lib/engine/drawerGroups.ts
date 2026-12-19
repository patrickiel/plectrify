import { tone3000Category } from './tone3000';
import type { CataloguePackage } from './catalogue';
import { byName } from './patches';
import type { Patch, PluginInfo } from './types';

/**
 * Grouping for the edit-mode module drawer: which heading a patch sits under,
 * and how the plugin list buckets by manufacturer. Pure functions over the
 * lists the UI already holds — patches, plugins, catalogue — so the drawer
 * component stays presentation and this stays testable.
 *
 * **Every heading is automatic.** Nobody files anything: a patch is either
 * the user's own, a TONE3000 download (by its gear), or part of a pack (by the
 * package that installed it), and a plugin sits under its maker. What the user
 * adds on top is tags, which filter rather than file (drawerTags.ts). Headings
 * used to be typed categories with hand-ordered tiles under each; that was a
 * second filing system to keep tidy, and it is the whole of what this
 * replaced.
 */

/** Manufacturer heading for plugins that report no vendor. Also absorbs
    single-plugin vendors, so a big plugin folder stays a short list of real
    groups instead of a column of one-item headings. Sorts last. */
export const UNKNOWN_MAKER = 'Other';

/** The heading for the patches the user saved. */
export const MY_PATCHES_HEADING = 'My patches';

/** What a catalogue package put in the drawer: the pack patches it installed
    and the plugins it registered. Empty for a package the drawer has nothing
    to show for — an IR or capture pack, or anything not installed yet — which
    is what the Packages panel asks before offering to jump here at all.

    Patch ids are matched exactly as `packageForPatch` matches them, and only
    against pack patches: a patch the user saved is theirs, however its file
    happens to be named. */
export function packageDrawerItems(
  packageId: string,
  patches: readonly Patch[],
  plugins: readonly PluginInfo[],
): { patchIds: string[]; pluginIds: string[] } {
  return {
    patchIds: patches
      .filter((patch) => patch.readOnly && isPatchOfPackage(patch, packageId))
      .map((patch) => patch.id),
    pluginIds: plugins
      .filter((plugin) => plugin.packageId === packageId)
      .map((plugin) => plugin.id),
  };
}

/** The installed folder is named for the package id, so the join is exact —
    with a prefix fallback for a pack that ships several patches as
    `<packageId>_<name>` folders. */
function isPatchOfPackage(patch: Patch, packageId: string): boolean {
  return patch.id === packageId || patch.id.startsWith(`${packageId}_`);
}

/** The id of the package a pack patch came from, or undefined for a patch the
    user saved themselves. What the **Pack** badge points at: the badge says a
    patch arrived with a package, and this is the package it names. Only ever
    asked of a `readOnly` patch — a user's own patch id may coincide with a
    package's, and their patch is still theirs. */
export function packageIdForPatch(
  patch: Patch,
  packages: readonly CataloguePackage[],
): string | undefined {
  return patch.readOnly ? packageForPatch(patch, packages)?.id : undefined;
}

/** The package a pack patch came from. */
function packageForPatch(
  patch: Patch,
  packages: readonly CataloguePackage[],
): CataloguePackage | undefined {
  // Exact before prefix across the whole list: a package whose id is another's
  // prefix must not claim the longer one's patches just by sorting first.
  return (
    packages.find((pkg) => pkg.id === patch.id) ??
    packages.find((pkg) => isPatchOfPackage(patch, pkg.id))
  );
}

/** Which automatic heading a patch sits under. */
export type PatchHeadingKind = 'mine' | 'tone3000' | 'pack';

/** One heading's patches — the shape both the drawer and a module's patch
    menu list. `key` is stable for a heading; `label` is how a menu prints it.
    A TONE3000 heading also carries its gear alone (`detail`), since the
    drawer draws TONE3000's wordmark in place of the word. */
export interface PatchGroup {
  key: string;
  kind: PatchHeadingKind;
  label: string;
  detail?: string;
  patches: Patch[];
}

/** The heading a patch sits under. First answer wins:

    1. A TONE3000 download, by its gear — "TONE3000 · Amp + Cab". Before the
       pack test, though no pack ships one: a tone's credit is what the
       heading is for.
    2. A pack's patch (`readOnly`), by the package that installed it —
       "Pack · JTM45". A pack this build's catalogue does not list (withdrawn
       since it was installed) still sits with the packs, under "Packs".
    3. Everything else is the user's own: "My patches". */
export function patchHeading(
  patch: Patch,
  packages: readonly CataloguePackage[],
): Omit<PatchGroup, 'patches'> {
  if (patch.tone3000) {
    const [root, gear] = tone3000Category(patch.tone3000);
    return { key: `tone3000:${gear}`, kind: 'tone3000', label: `${root} · ${gear}`, detail: gear };
  }
  if (patch.readOnly) {
    const pkg = packageForPatch(patch, packages);
    return pkg
      ? { key: `pack:${pkg.id}`, kind: 'pack', label: `Pack · ${pkg.name}` }
      : { key: 'pack:', kind: 'pack', label: 'Packs' };
  }
  return { key: 'mine', kind: 'mine', label: MY_PATCHES_HEADING };
}

const headingCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** The patches under their headings, in the drawer's reading order: the
    user's own first (what they made is what they reach for), then TONE3000
    by gear, then the packs, each run A–Z by heading. Within a heading the
    patches sort by name — a pack's authored `order` first, as everywhere
    (`byName`). */
export function patchGroups(
  patches: readonly Patch[],
  packages: readonly CataloguePackage[],
): PatchGroup[] {
  const groups = new Map<string, PatchGroup>();
  for (const patch of patches) {
    const heading = patchHeading(patch, packages);
    const group = groups.get(heading.key);
    if (group) group.patches.push(patch);
    else groups.set(heading.key, { ...heading, patches: [patch] });
  }
  const rank = { mine: 0, tone3000: 1, pack: 2 } as const;
  return [...groups.values()]
    .map((group) => ({ ...group, patches: [...group.patches].sort(byName) }))
    .sort((a, b) => rank[a.kind] - rank[b.kind] || headingCollator.compare(a.label, b.label));
}

const pluginNameCollator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
});

/** The makers that tag their plugins automatically, so a company is a filter
    chip in the Plugins tab: every maker with a heading of its own in the plugin list, which
    is every one reporting at least two of the drawer's plugins. A maker with
    one plugin is a chip that narrows to one card, the same reason it gets no
    heading. Never the catch-all: "Other" is not a company. */
export function makerTagNames(plugins: readonly PluginInfo[]): Set<string> {
  const counts = new Map<string, number>();
  for (const plugin of plugins) {
    const maker = plugin.manufacturer?.trim();
    if (maker && maker !== UNKNOWN_MAKER) counts.set(maker, (counts.get(maker) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, n]) => n > 1).map(([maker]) => maker));
}

/** The plugins bucketed under their manufacturer, vendors A→Z with the
    catch-all bucket pushed to the end. A vendor with a single plugin is no
    group worth a heading, so it joins the catch-all alongside the plugins
    that report no vendor at all. Entries are name-sorted within a bucket. */
export function groupPluginsByMaker(plugins: readonly PluginInfo[]): [string, PluginInfo[]][] {
  const sorted = [...plugins].sort((a, b) => pluginNameCollator.compare(a.name, b.name));

  const buckets = new Map<string, PluginInfo[]>();
  for (const plugin of sorted) {
    const maker = plugin.manufacturer?.trim() || UNKNOWN_MAKER;
    const bucket = buckets.get(maker);
    if (bucket) bucket.push(plugin);
    else buckets.set(maker, [plugin]);
  }

  const others = buckets.get(UNKNOWN_MAKER) ?? [];
  buckets.delete(UNKNOWN_MAKER);
  for (const [maker, makerPlugins] of buckets) {
    if (makerPlugins.length === 1) {
      others.push(makerPlugins[0]);
      buckets.delete(maker);
    }
  }

  const groups = [...buckets].sort(([a], [b]) => pluginNameCollator.compare(a, b));
  // Merged from several vendors, so the drawer needs sorting of its own.
  if (others.length) {
    groups.push([UNKNOWN_MAKER, others.sort((a, b) => pluginNameCollator.compare(a.name, b.name))]);
  }
  return groups;
}
