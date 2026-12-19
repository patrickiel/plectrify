<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { ArrowClockwiseIcon, DotsSixVerticalIcon, StarIcon } from 'phosphor-svelte';
  import FavoritesOrderSwitch from './FavoritesOrderSwitch.svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import type { ModuleStyleUpdate, PluginScanState } from '../../lib/engine/EngineBridge';
  import type {
    BlacklistedPlugin,
    DrawerBarKey,
    DrawerPluginSize,
    DrawerTabKey,
    FavoritesSort,
    HiddenPlugin,
    Patch,
    PluginInfo,
    RackPictures,
  } from '../../lib/engine/types';
  import { pluginIdentityKey } from '../../lib/engine/patches';
  import {
    drawerPictureFor,
    EMPTY_THUMBNAILS,
    pictureCopyFor,
    pluginPictureFor,
    thumbnailFor,
    thumbnailSizeFor,
    thumbnailStatusFor,
    type PictureSize,
    type PluginThumbnailState,
  } from '../../lib/engine/pluginThumbnails';
  import { drawnPictureHeight, patchCoverBox, type PictureBox } from './drawerPicture';
  import { devicePixelRatio } from '../../lib/devicePixels.svelte';
  import {
    HIDE_PLUGIN_DRAG_TYPE,
    hidePluginDragData,
    visiblePlugins,
  } from '../../lib/engine/hiddenPlugins';
  import type { CatalogueState } from '../../lib/engine/catalogue';
  import type { Attachment } from 'svelte/attachments';
  import { packageDrawerItems, packageIdForPatch } from '../../lib/engine/drawerGroups';
  import {
    addTag,
    canonicalTag,
    deleteTag,
    isFavorite,
    removeTag,
    renameTag,
    setFavorite,
    tagCounts,
    tagNames,
    tagsOf,
    type DrawerTagState,
    type TagKind,
    type TagSubject,
  } from '../../lib/engine/drawerTags';
  import { DrawerDrag } from './drawerDrag.svelte';
  import { SORT_MS, TileSort } from './tileSort.svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';
  import {
    barWith,
    buildDrawerTree,
    drawnHeadings,
    drawnThrough,
    FIRST_DRAWN_ITEMS,
    LATER_DRAWN_ITEMS,
    hasBothFormats,
    patchTitle,
    resolveOpenBar,
    type DrawerBar,
    type DrawerFormatFilter,
  } from './drawerTree';
  import { onRevealRequest, type RevealRequest } from './reveal';
  import { estimateSectionHeight, type SectionMeasure } from './sectionHeights';
  import { DrawerResize } from './drawerResize.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import DrawerShelf from './DrawerShelf.svelte';
  import DrawerTagChips from './DrawerTagChips.svelte';
  import DrawerTagMenu from './DrawerTagMenu.svelte';
  import PluginTile from './PluginTile.svelte';
  import PatchTile from './PatchTile.svelte';
  import PluginPictureMenu from './PluginPictureMenu.svelte';
  import Tone3000Logo from '../tone3000/Tone3000Logo.svelte';
  import BrowseTone3000Tile from '../tone3000/BrowseTone3000Tile.svelte';

  /**
   * The edit-mode module drawer: everything a module can be made from, laid
   * out to be dragged onto the rack's insert points. Two tabs in the lid —
   * Patches (a patch is a ready-made module: knobs, look and tone) and
   * Plugins — under one search. Under the lid, one row says how the open tab
   * is narrowed: Favourites and the tags as chips, and on the right how many
   * of its items are showing, with the way back to all of them. Headings in
   * the list are automatic: the user's own patches, TONE3000 downloads by
   * gear, each pack by name, and plugins by maker (drawerGroups.ts). What the
   * user adds is tags and favourites (drawerTags.ts); a search or a chip
   * flattens the list into one A–Z grid (drawerTree.ts).
   *
   * A click on a card opens its tag menu (DrawerTagMenu); it places
   * nothing, since the insert point is the user's to choose, so a card's one
   * way into the rack is the drag.
   *
   * Dumb on purpose: every list arrives as a prop and every action leaves as
   * a callback, so the in-flight drag state can live in Rack beside the
   * module-move drag it shares drop zones with.
   */
  interface Props {
    patches: Patch[];
    plugins: PluginInfo[];
    catalogue: CatalogueState;
    pluginScan: PluginScanState;
    blacklisted: BlacklistedPlugin[];
    /** Pictures of plugins (pluginThumbnails.ts): a chip with one carries it
        small, and its tooltip shows it large. Chips without stay text. */
    thumbnails?: PluginThumbnailState;
    /** Whether a plugin's picture can be captured from its editor here —
        `HostCapabilities.thumbnailBatch`, off inside a DAW. Choosing an image
        and removing a picture are offered either way. */
    pictureCapture?: boolean;
    /** The picture actions of a plugin entry's picture menu (issue #84):
        capture its editor (the plugin is created off the signal chain for a
        moment), choose an image file, or forget the picture. */
    onCapturePicture?: (plugin: PluginInfo) => void;
    onChoosePicture?: (plugin: PluginInfo) => void;
    onRemovePicture?: (plugin: PluginInfo) => void;
    /** Plugins the user left out of the Plugins bar (persisted app setting).
        Nothing else here is narrowed by it: `plugins` stays the whole library,
        so a patch tile for a hidden plugin still drags. */
    hiddenPlugins: HiddenPlugin[];
    /** Drawer height in CSS pixels (persisted app setting, pre chrome
        scale); committed back through onSetHeight when the top edge is
        dragged. */
    height: number;
    onSetHeight: (px: number) => void;
    /** Collapsed to the shelf alone — the grab bar plus the header row
        (persisted). A click on the bar toggles it; dragging the bar up
        expands, and a drag released in the bottom tenth of the workspace
        collapses. */
    collapsed: boolean;
    onSetCollapsed: (collapsed: boolean) => void;
    /** The open tab (`AppSettings.drawerOpenBar`, persisted). */
    openBar: DrawerTabKey | null;
    onSetOpenBar: (tab: DrawerTabKey) => void;
    /** Whether the tag row's chips show (`AppSettings.drawerTagRow`). */
    tagRow: boolean;
    onSetTagRow: (shown: boolean) => void;
    /** Tags and favourites (persisted app settings); every edit leaves as a
        partial change to them. */
    tagState: DrawerTagState;
    onSetTagState: (change: Partial<DrawerTagState>) => void;
    /** How large the drawer draws its pictures (persisted app setting), set
        by the switch in its header: the Plugins bar's text chips or tiles
        led by the plugin's picture, and the plugin picture on patch tiles
        (none at small; see `PATCH_PICTURE_HEIGHTS`). */
    pluginSize?: DrawerPluginSize;
    onSetPluginSize?: (size: DrawerPluginSize) => void;
    /** The chrome's zoom (`AppSettings.uiScale`), which the drawer is drawn
        at: part of how many pixels a plugin picture covers. */
    uiScale?: number;
    /** Whether module cards show their picture (`AppSettings.rackPictures`).
        A patch tile previews the card its drop creates, so it follows the
        same rule for the plugin picture it draws (issue #90). */
    rackPictures?: RackPictures;
    /** How tall the drawer may grow right now, in the same pre-scale CSS
        pixels — the workspace's measured height, so "fully expanded" means
        exactly that and no further. */
    maxHeight: number;
    /** Sunk to the shelf for the moment — Rack raises this a breath after
        a drag leaves the drawer, so the chain being aimed at is not
        half-covered by the very panel the tile came from. A breath after,
        never synchronously in dragstart: collapsing under the source in the
        same task its drag begins aborts a native drag. Visual only: unlike
        `collapsed`, nothing is persisted, and the drawer rises back the
        instant the drag ends. */
    lowered: boolean;
    /** A tile or chip drag began / ended. `holdDrawer` asks Rack not to
        lower the drawer yet: the drag may be a move within the Favourites
        tab's custom order, so the drawer stays until `onReleaseDrawer`. */
    onDragStart: (payload: {
      pluginId: string;
      patchId?: string;
      tone3000?: boolean;
      holdDrawer?: boolean;
    }) => void;
    /** A held drag (above) has left the drawer: lower it now. */
    onReleaseDrawer?: () => void;
    /** How the Favourites tab is ordered (`AppSettings.favoritesSort`). */
    favoritesSort: FavoritesSort;
    onSetFavoritesSort: (sort: FavoritesSort) => void;
    onDragEnd: () => void;
    onRenamePatch: (patchId: string, name: string) => void;
    /** Change a patch's look from its tile, without loading it or touching
        its tone — see `EngineBridge.setPatchLook`. */
    onSetPatchLook: (patchId: string, look: ModuleStyleUpdate) => void;
    onDeletePatch: (patchId: string) => void;
    onScan: () => void;
    onManageBlacklist: () => void;
    /** Open the TONE3000 browser with no module in mind — whatever the user
        picks becomes a patch here in the drawer. */
    onBrowseTone3000: () => void;
    /** The installed Neural Amp Modeler, so the TONE3000 tile can be dragged
        onto the rack the way a patch is. Absent disables the drag: there would
        be no plugin to build the module from. */
    namPluginId?: string;
    /** Patch ids whose TONE3000 capture is missing from disk. */
    missingCaptures?: ReadonlySet<string>;
    onRepairPatch?: (patchId: string) => void;
    /** Open a tone's page on TONE3000 — what a patch tile's T3K mark does. */
    onOpenToneUrl?: (url: string) => void;
    /** Show a package in the Packages panel — what a pack patch's **Pack**
        badge does. The drawer resolves which package; the caller owns opening
        the sidebar, since the panel is only mounted while it is the active
        tool. */
    onShowPackage?: (packageId: string) => void;
    /** What a plugin in the legacy format is called on this platform — its
        file extension (`.dll`, `.vst`, `.so`), which is the badge a legacy
        plugin's tile carries. The format itself is never named; see
        legacyPlugins.ts. */
    legacyExtension?: string;
  }

  let {
    patches,
    plugins,
    catalogue,
    pluginScan,
    blacklisted,
    thumbnails = EMPTY_THUMBNAILS,
    pictureCapture = false,
    onCapturePicture,
    onChoosePicture,
    onRemovePicture,
    hiddenPlugins,
    height,
    onSetHeight,
    collapsed,
    onSetCollapsed,
    openBar,
    onSetOpenBar,
    tagRow,
    onSetTagRow,
    tagState,
    onSetTagState,
    pluginSize = 'medium',
    uiScale = 1,
    rackPictures = 'perModule',
    onSetPluginSize,
    maxHeight,
    lowered,
    onDragStart,
    onReleaseDrawer,
    favoritesSort,
    onSetFavoritesSort,
    onDragEnd,
    onRenamePatch,
    onSetPatchLook,
    onDeletePatch,
    onScan,
    onManageBlacklist,
    onBrowseTone3000,
    namPluginId,
    missingCaptures,
    onRepairPatch,
    onOpenToneUrl,
    onShowPackage,
    legacyExtension,
  }: Props = $props();

  let query = $state('');
  const searching = $derived(query.trim() !== '');

  /** The chips chosen: any number of tags per tab, of which one must hold —
      patches and plugins keep separate tags. Local, like the search: a filter
      is a question asked now, and a drawer that reopened already narrowed
      would look half-empty. */
  let chosenTags = $state<Record<DrawerBarKey, string[]>>({ patches: [], plugins: [] });
  /** The open bar's chip row is in its rename/delete mode. */
  let editingTags = $state(false);

  /** The bare plugins this drawer offers: the library minus what was hidden. */
  const shownPlugins = $derived(visiblePlugins(plugins, hiddenPlugins));

  /** The format switch. Offered only while the library holds both formats and
      this build loads the older one; otherwise it reads as 'all' whatever was
      last chosen, so a rescan that drops the last .so plugin cannot leave the
      list filtered down to nothing. */
  let formatChoice = $state<DrawerFormatFilter>('all');
  const showFormatToggle = $derived(legacyExtension !== undefined && hasBothFormats(shownPlugins));
  const format = $derived(showFormatToggle ? formatChoice : 'all');

  /** The package a pack patch's **Pack** badge points at, or undefined — for a
      patch the user saved, or for a pack whose package this build's catalogue
      does not list (an entry withdrawn since it was installed). The badge then
      stays the plain label it has always been rather than offering a jump to a
      row that is not there. */
  function packageIdOf(patch: Patch): string | undefined {
    return packageIdForPatch(patch, catalogue.items);
  }

  /** Named once: it is the button's own words and its aria-label, and the
      narrow header shows only the latter. */
  const scanLabel = $derived(plugins.length === 0 ? 'Scan for plugins' : 'Rescan');

  const scanning = $derived(pluginScan.status === 'scanning');

  /** Declared before `sunk`, which reads it. */
  const drag = new DrawerDrag(
    () => lowered,
    () => {
      if (favSort.dragKey !== null) onReleaseDrawer?.();
    },
  );

  /** Down to the shelf, whether the user parked it there or a drag out of the
      drawer is holding it out of the way — unless that drag has come back
      over it (see DrawerDrag). */
  const sunk = $derived(collapsed || (lowered && !drag.dragBack));
  /** Constructed after `sunk`, which it reads. */
  const resize = new DrawerResize({
    collapsed: () => collapsed,
    height: () => height,
    maxHeight: () => maxHeight,
    sunk: () => sunk,
    onSetHeight: (px) => onSetHeight(px),
    onSetCollapsed: (next) => onSetCollapsed(next),
  });

  /** pluginName -> plugin id, for making a patch tile draggable (and dimming
      the ones whose plugin is not installed). */
  // Keyed by name *and* format: a `.dll` and a `.vst3` can share a name, and a
  // patch tile must drag the one its state was saved from.
  const pluginIdByIdentity = $derived(
    new Map(plugins.map((p) => [pluginIdentityKey(p.name, p.format), p.id])),
  );

  /** Everything the list draws, in one pure pass — see drawerTree.ts. */
  const tree = $derived(
    buildDrawerTree({
      patches,
      plugins: shownPlugins,
      packages: catalogue.items,
      tagState,
      filter: { query, format, tags: chosenTags },
      legacyExtension,
      favoritesSort,
    }),
  );

  /** How many of each tab's items are drawn: the first few rows at once and
      the rest a slice at a time straight after (the effect below). A change
      of filter is a new list and starts again. See `drawnHeadings` for what
      this saves. */
  const filterKey = $derived(JSON.stringify([query.trim(), format, chosenTags]));
  let drawnLimit = $derived.by((): Record<DrawerBarKey, number> => {
    void filterKey;
    return { patches: FIRST_DRAWN_ITEMS, plugins: FIRST_DRAWN_ITEMS };
  });
  const drawnPatches = $derived(drawnHeadings(tree.patches.headings, drawnLimit.patches));
  const drawnPlugins = $derived(drawnHeadings(tree.plugins.headings, drawnLimit.plugins));

  // Effect: the rest of a long tab arrives a slice at a time once its first
  // rows are up, which is timer work. Not as the list is scrolled: each slice
  // changes the list's height, and one that lands mid-scroll makes the
  // scrollbar's thumb jump. Drawn straight away, the list has its real height
  // within a second of being opened and keeps it.
  $effect(() => {
    const key = storedOpen;
    if (key === 'favorites' || !(key === 'patches' ? drawnPatches : drawnPlugins).more) return;
    const timer = setTimeout(() => {
      drawnLimit = { ...drawnLimit, [key]: drawnLimit[key] + LATER_DRAWN_ITEMS };
    }, 40);
    return () => clearTimeout(timer);
  });

  /** The tags in use, per kind: patches and plugins keep separate tags, so
      each card's tag menu offers its own kind's, and Edit tags lists the open
      tab's. */
  const patchTagNames = $derived(tagNames(patches, [], tagState));
  const pluginTagNames = $derived(tagNames([], shownPlugins, tagState));
  /** How many cards of each kind carry each tag, for the tag menu's rows. */
  const patchTagCounts = $derived(tagCounts(patches, [], tagState));
  const pluginTagCounts = $derived(tagCounts([], shownPlugins, tagState));

  const storedOpen = $derived(resolveOpenBar(openBar, tree));

  /** The open tab's bar, when it is one: Favourites mixes both kinds, so it
      has no tags of its own to chip, choose or edit. */
  const openBarKey = $derived<DrawerBarKey | undefined>(
    storedOpen === 'favorites' ? undefined : storedOpen,
  );
  /** The open tab's tags, for Edit tags. */
  const openTagNames = $derived(
    openBarKey === 'patches' ? patchTagNames : openBarKey === 'plugins' ? pluginTagNames : [],
  );
  const openKind = $derived<TagKind>(openBarKey === 'plugins' ? 'plugin' : 'patch');

  /** Each tab's list, the open one, and the others — which a search still
      reads, so their tabs can say how many it found there. */
  const tabTrees = $derived({
    favorites: tree.favorites,
    patches: tree.patches,
    plugins: tree.plugins,
  });
  const openTree = $derived(tabTrees[storedOpen]);
  /** The other tabs with something to show: Favourites only while anything
      is starred, since it has no tab otherwise. */
  const otherTrees = $derived(
    (['favorites', 'patches', 'plugins'] as const)
      .filter((key) => key !== storedOpen && (key !== 'favorites' || tree.favorites.total > 0))
      .map((key) => tabTrees[key]),
  );

  const TAB_LABELS: Record<DrawerTabKey, string> = {
    favorites: 'Favourites',
    patches: 'Patches',
    plugins: 'Plugins',
  };

  function selectBar(key: DrawerTabKey) {
    editingTags = false;
    // A tab is also the way back into a collapsed drawer: pressing one asks to
    // see that list.
    if (collapsed) onSetCollapsed(false);
    if (key === storedOpen) return;
    // The tab being left keeps what its scroll offset needs and no more, so
    // coming back to it costs what is in view rather than everything that was
    // ever scrolled past. Favourites is drawn whole: it is a short list.
    if (openBarKey) {
      const drawn = Math.min(drawnLimit[openBarKey], openTree.count);
      drawnLimit = {
        ...drawnLimit,
        [openBarKey]: Math.ceil(drawn * barReach[openBarKey]) + FIRST_DRAWN_ITEMS,
      };
    }
    onSetOpenBar(key);
  }

  /** The other tabs' matches, shown on them while a search is typed. */
  const tabHits = $derived(
    searching
      ? Object.fromEntries(otherTrees.filter((t) => t.count > 0).map((t) => [t.key, t.count]))
      : undefined,
  );

  /** Show or hide the tag row. Hiding it drops the tags chosen there, which
      would otherwise go on narrowing the list with nothing on screen to say
      so or to undo it. */
  function setTagRow(shown: boolean) {
    if (!shown) chosenTags = { patches: [], plugins: [] };
    onSetTagRow(shown);
  }

  /** A plain click chooses a tag alone, or with it already the only one,
      unchooses it; with the multi-select key held (`adding`) it joins or
      leaves the others. */
  function toggleChip(tag: string, adding: boolean) {
    if (!openBarKey) return;
    const chosen = chosenTags[openBarKey];
    if (adding)
      chosenTags[openBarKey] = chosen.includes(tag)
        ? chosen.filter((t) => t !== tag)
        : [...chosen, tag];
    else chosenTags[openBarKey] = chosen.length === 1 && chosen[0] === tag ? [] : [tag];
  }

  function renameTagEverywhere(from: string, raw: string) {
    const change = renameTag(openKind, from, raw, patches, shownPlugins, tagState);
    if (Object.keys(change).length === 0 || !openBarKey) return;
    // A chosen chip follows its tag, in the spelling the rename wrote, rather
    // than filtering on a word nothing carries any more.
    const to = canonicalTag(
      raw,
      openTagNames.filter((t) => t !== from),
    );
    chosenTags[openBarKey] = [...new Set(chosenTags[openBarKey].map((t) => (t === from ? to : t)))];
    onSetTagState(change);
  }

  function deleteTagEverywhere(tag: string) {
    if (!openBarKey) return;
    chosenTags[openBarKey] = chosenTags[openBarKey].filter((t) => t !== tag);
    onSetTagState(deleteTag(openKind, tag, patches, tagState));
  }

  /** Whether anything narrows the open tab — the search, a chip, or (on any
      tab holding plugins) the plugin type chosen in the view menu, which is
      otherwise out of sight. The count on the tag row then reads "n of
      total" and offers the way back. */
  const narrowed = $derived(
    searching ||
      (openBarKey !== undefined && chosenTags[openBarKey].length > 0) ||
      (storedOpen !== 'patches' && format !== 'all'),
  );

  /** The chips show: asked for in the view menu, and on a tab with tags. */
  const chipsShown = $derived(tagRow && openBarKey !== undefined);

  const NOUNS: Record<DrawerTabKey, [string, string]> = {
    favorites: ['favourite', 'favourites'],
    patches: ['patch', 'patches'],
    plugins: ['plugin', 'plugins'],
  };
  const noun = (key: DrawerTabKey, n: number) => NOUNS[key][n === 1 ? 0 : 1];

  /** Clear filters: the search too, unlike showEverything, which a reveal
      calls after clearing the search itself. */
  function clearFilters() {
    query = '';
    showEverything();
  }

  function showEverything() {
    chosenTags = { patches: [], plugins: [] };
    formatChoice = 'all';
  }

  // --- Tagging ---------------------------------------------------------------

  /** A click on a plugin entry opens its tag menu while the tag filters show,
      by pressing the menu's own button beside it, so the menu hangs off the
      same place either way. */
  function openTagMenu(e: MouseEvent) {
    if (!tagRow) return;
    (e.currentTarget as HTMLElement).parentElement
      ?.querySelector<HTMLElement>('[data-tag-menu]')
      ?.click();
  }

  function toggleFavorite(subject: TagSubject) {
    onSetTagState(setFavorite(subject, !isFavorite(subject, tagState), tagState));
  }

  const patchSubject = (patch: Patch): TagSubject => ({ kind: 'patch', patch });
  const pluginSubject = (plugin: PluginInfo): TagSubject => ({ kind: 'plugin', plugin });

  // --- Reveal ---------------------------------------------------------------
  // "Show me this in the drawer", asked by the Packages panel about a package
  // it has just installed, by a TONE3000 download about the patch it has just
  // produced and by a module card about its plugin (see reveal.ts). Everything
  // between that request and the tile being visible is this drawer's problem:
  // a filter may be hiding it, its bar may be closed, the drawer itself may be
  // collapsed, and the list may be scrolled somewhere else entirely.

  /** The scrolling list, so a tile is looked up inside the drawer — Rack's
      drag ghost is a PatchTile too, and it carries the same patch id. */
  let listEl = $state<HTMLDivElement>();
  /** Ids drawn with the pulse right now; cleared once it has run its two. */
  let revealedIds = $state<ReadonlySet<string>>(new Set());
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  /** The same, for the TONE3000 card, which has no id to be in that set: it
      is one card in a fixed place — first on the Patches tab — rather than
      one of a list. */
  let browseRevealed = $state(false);
  let browseTimer: ReturnType<typeof setTimeout> | undefined;

  /** Two 0.6s pulses (see --animate-reveal-pulse), plus a breath so the last
      one finishes rather than being cut off mid-fade. */
  const REVEAL_MS = 1400;

  /** How long a request waits for the thing it names to turn up in the props.
      A reveal is asked for the moment the engine says the work is done, and
      the list it must be found in arrives on a push of its own — a downloaded
      tone's patch typically lands a beat later. Bounded, so a request naming
      something that never arrives (a content package the drawer cannot show)
      still ends as it did before: silently. */
  const RESOLVE_TIMEOUT_MS = 2000;
  const RESOLVE_POLL_MS = 60;

  /** The one thing that budget cannot cover: a package's plugin is not in this
      list until the scan that follows the install has put it there, and a scan
      is measured in seconds. So while one is running the wait does not count —
      the request is for something that is on its way, and the reveal lands on
      the list that finally has it. Bounded all the same, so a scan that never
      ends does not leave this polling for the life of the drawer. */
  const RESOLVE_SCAN_MAX_MS = 2 * 60 * 1000;

  /** The drawer tiles a request names. A package is looked up through what it
      installed; a patch is the tile itself — a downloaded tone belongs to no
      package, and its id is the one the drawer draws. */
  function revealIds(request: Exclude<RevealRequest, { kind: 'browse' }>): string[] {
    if (request.kind === 'patch')
      return patches.some((p) => p.id === request.id) ? [request.id] : [];
    if (request.kind === 'plugin') {
      const key = pluginIdentityKey(request.name, request.format);
      return shownPlugins
        .filter((p) => pluginIdentityKey(p.name, p.format) === key)
        .map((p) => p.id);
    }
    const { patchIds, pluginIds } = packageDrawerItems(request.id, patches, shownPlugins);
    return [...patchIds, ...pluginIds];
  }

  async function resolveReveal(
    request: Exclude<RevealRequest, { kind: 'browse' }>,
  ): Promise<string[]> {
    const hardStop = performance.now() + RESOLVE_SCAN_MAX_MS;
    let deadline = performance.now() + RESOLVE_TIMEOUT_MS;
    for (;;) {
      const ids = revealIds(request);
      if (ids.length > 0) return ids;
      // A scan in flight means the thing asked for may still be on its way
      // into this list, so the budget starts again from here; the hard stop is
      // what ends a wait for something that is never coming.
      if (scanning) deadline = performance.now() + RESOLVE_TIMEOUT_MS;
      if (performance.now() >= Math.min(deadline, hardStop)) return ids;
      await new Promise((resolve) => setTimeout(resolve, RESOLVE_POLL_MS));
    }
  }

  /** Where each tab's list was scrolled to, so switching between Patches and
      Plugins comes back to the same place. The list is remounted per tab,
      so the offset has to live out here; it is plain data, not state —
      nothing draws from it, the list only reads it once as it mounts. */
  const barScroll: Record<DrawerTabKey, number> = { favorites: 0, patches: 0, plugins: 0 };
  /** How far down each tab's drawn list the view reaches, as a share of the
      list's height: what `selectBar` keeps of a tab it leaves. */
  const barReach: Record<DrawerTabKey, number> = { favorites: 0, patches: 0, plugins: 0 };

  /** Restores a bar body's scroll offset as it mounts and records it as it
      changes. */
  // Each section's measured height, for the ones `content-visibility` skips:
  // outlives the tab panel's remount, so a restored offset lands where it was
  // left (see sectionHeights.ts). A plain Map on purpose: it is read only
  // when a section mounts, and a reactive one would re-render every section
  // each time one is measured.
  // One map per tab and tile size, so a section never measured is judged by
  // its own kind: a patch tile says nothing about a plugin chip's height.
  const sectionHeights = new Map<string, Map<string, SectionMeasure>>();
  function heightsOf(bar: DrawerBarKey): Map<string, SectionMeasure> {
    const scope = `${bar}:${pluginSize}`;
    let heights = sectionHeights.get(scope);
    if (!heights) sectionHeights.set(scope, (heights = new Map()));
    return heights;
  }
  // The list of a section still being drawn (see drawnLimit), kept apart so a
  // part's height never passes for the whole section's: what `sectionFloor`
  // judges the rest of that section by.
  const partHeights = new Map<string, SectionMeasure>();

  function sectionKey(bar: DrawerBarKey, groupKey: string): string {
    return `${bar}:${pluginSize}:${groupKey}`;
  }

  /** The height a skipped section stands in at. Not `auto`: that is the
      height the browser last saw the section at, which for one that has just
      been given its last items is the height it had without them. */
  function sectionSize(bar: DrawerBarKey, groupKey: string, count: number): string {
    return `${estimateSectionHeight(heightsOf(bar), groupKey, count)}px`;
  }

  /** Records the height of the section around this list whenever the list
      resizes, and only then lets the browser skip the section (`measured`):
      a section is laid out for real once before it may stand in at a height,
      so the height it stands in at is its own and the list does not change
      length as it is scrolled through. A section that mounts with the same
      items it was last measured with is skippable from the start; one still
      being drawn (`count` short of `all`) is not skipped at all. A skipped
      section's list is not laid out and reports nothing. */
  function measureSection(
    bar: DrawerBarKey,
    groupKey: string,
    count: number,
    all: number,
  ): Attachment<HTMLElement> {
    return (list) => {
      const section = list.parentElement;
      if (!section) return;
      const key = sectionKey(bar, groupKey);
      const heights = heightsOf(bar);
      const whole = count === all;
      section.classList.toggle('measured', whole && heights.get(groupKey)?.count === count);
      const observer = new ResizeObserver(() => {
        const style = getComputedStyle(section);
        const height =
          section.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
        if (height <= 0) return;
        if (!whole) {
          partHeights.set(key, { height: list.offsetHeight, count });
          return;
        }
        heights.set(groupKey, { height, count });
        section.style.containIntrinsicHeight = `${height}px`;
        section.classList.add('measured');
      });
      observer.observe(list);
      return () => observer.disconnect();
    };
  }

  /** The least height of a section only part of whose items are drawn yet:
      the height it will have with all of them, so the list is its full length
      from the start and the scrollbar does not move as the rest arrive. Exact
      for a section measured with these items (a tab come back to); otherwise
      judged by the part drawn so far and corrected as it grows. */
  function sectionFloor(
    bar: DrawerBarKey,
    groupKey: string,
    count: number,
    all: number,
  ): string | undefined {
    if (count === all) return undefined;
    const heights = heightsOf(bar);
    const part = partHeights.get(sectionKey(bar, groupKey));
    const height =
      heights.get(groupKey)?.count !== all && part
        ? (part.height / part.count) * all
        : estimateSectionHeight(heights, groupKey, all);
    // The section's bottom padding is outside what is measured.
    return `calc(${Math.round(height)}px + 0.75rem)`;
  }

  /** The same for the sections a tab has not begun to draw: the height of the
      block that stands in for them. */
  function undrawnHeight(
    bar: DrawerBarKey,
    headings: readonly { key: string; items: readonly unknown[] }[],
    drawn: number,
  ): number {
    const heights = heightsOf(bar);
    let height = 0;
    for (const heading of headings.slice(drawn))
      height += estimateSectionHeight(heights, heading.key, heading.items.length);
    return height;
  }

  function keepScroll(key: DrawerTabKey): Attachment<HTMLElement> {
    return (el) => {
      el.scrollTop = barScroll[key];
      const save = () => {
        barScroll[key] = el.scrollTop;
        barReach[key] = (el.scrollTop + el.clientHeight) / el.scrollHeight;
      };
      el.addEventListener('scroll', save, { passive: true });
      return () => el.removeEventListener('scroll', save);
    };
  }

  onMount(() => {
    const stop = onRevealRequest(async (request) => {
      // The TONE3000 card is first on the Patches tab, whatever the filter:
      // nothing to resolve — raising the drawer onto that tab and its top is
      // the whole of it.
      if (request.kind === 'browse') {
        if (collapsed) onSetCollapsed(false);
        if (storedOpen !== 'patches') onSetOpenBar('patches');
        barScroll.patches = 0;
        await tick();
        listEl?.querySelector('[role="tabpanel"]')?.scrollTo({ top: 0 });
        browseRevealed = true;
        clearTimeout(browseTimer);
        browseTimer = setTimeout(() => (browseRevealed = false), REVEAL_MS);
        return;
      }

      const ids = await resolveReveal(request);
      if (ids.length === 0) return;

      // A filter would be hiding the very thing we were asked to show, and a
      // collapsed drawer shows nothing at all.
      query = '';
      showEverything();
      const wasCollapsed = collapsed;
      if (wasCollapsed) onSetCollapsed(false);

      // The bars are derived from the filter just cleared. The first tab
      // holding one of the ids is opened — scrollToFirst lands the eye there,
      // and the pulse marks the rest wherever they sit.
      await tick();
      const wanted = new Set(ids);
      const bar = barWith(tree, wanted);
      if (bar && storedOpen !== bar) onSetOpenBar(bar);
      // The tile may sit past what its tab has drawn so far.
      if (bar) {
        const through =
          bar === 'patches'
            ? drawnThrough(tree.patches.headings, wanted)
            : drawnThrough(tree.plugins.headings, wanted);
        drawnLimit = {
          ...drawnLimit,
          [bar]: Math.max(drawnLimit[bar], through + FIRST_DRAWN_ITEMS),
        };
      }
      revealedIds = wanted;

      // A tab that was not open mounts its list on this tick, and a drawer
      // that was collapsed is still growing back to its stored height, so
      // where the tile ends up is not known until both have played out.
      await tick();
      const settle = wasCollapsed && !prefersReducedMotion.current ? 220 : 20;
      setTimeout(() => scrollToFirst(ids), settle);

      clearTimeout(revealTimer);
      revealTimer = setTimeout(() => (revealedIds = new Set()), REVEAL_MS);
    });
    return () => {
      stop();
      clearTimeout(revealTimer);
      clearTimeout(browseTimer);
    };
  });

  /** The first of them in the list's own order, centred. First rather than
      each: a package can install a dozen plugins, and the pulse marks all of
      them — the scroll only has to land the eye in the right place. */
  function scrollToFirst(ids: readonly string[]) {
    const selector = ids.map((id) => `[data-reveal-id="${CSS.escape(id)}"]`).join(',');
    const el = listEl?.querySelector(selector);
    el?.scrollIntoView({
      block: 'center',
      behavior: prefersReducedMotion.current ? 'instant' : 'smooth',
    });
  }

  /** The small chip's picture: h-5 by 30px. */
  const CHIP_PICTURE: PictureBox = { height: 20, minWidth: 30 };

  /** Device pixels per CSS pixel inside the drawer. */
  const pictureScale = $derived(devicePixelRatio() * (uiScale || 1));

  /** What a plugin's picture is drawn from in `box`: the shortest of the
      engine's copies tall enough for it at this scale. A picture whose size
      the engine did not send is taken for its own 600×400. */
  function drawnPicture(plugin: PluginInfo, size: PictureSize | undefined, box: PictureBox) {
    const height = drawnPictureHeight(size ?? { width: 600, height: 400 }, box, pictureScale);
    return drawerPictureFor(thumbnails, plugin, height) ?? '';
  }

  /** The plugin picture a patch tile draws under its title (issue #90):
      the patch's plugin's, by the same name + format identity the card the
      drop creates uses, at the height the drawer's size switch asks for and
      the copy that covers that box at this scale. None at small. */
  function patchTilePicture(patch: Patch) {
    const cover = patchCoverBox(pluginSize);
    if (cover === undefined) return undefined;
    const plugin = { name: patch.pluginName, format: patch.pluginFormat };
    const picture = pluginPictureFor(thumbnails, plugin);
    if (!picture) return undefined;
    // The picture covers the whole tile, caption band included.
    const box: PictureBox = { height: cover.height, minWidth: cover.width };
    const height = drawnPictureHeight(
      picture.size ?? { width: 600, height: 400 },
      box,
      pictureScale,
    );
    return { src: pictureCopyFor(picture, height) };
  }

  /** The picture menu's preview box (`w-64` less its padding, at 3:2). */
  const MENU_PREVIEW: PictureBox = { height: 163, minWidth: 244 };

  function startPluginDrag(e: DragEvent, plugin: PluginInfo) {
    if (!e.dataTransfer) return;
    e.dataTransfer.effectAllowed = 'copy';
    const payload = { pluginId: plugin.id };
    e.dataTransfer.setData('application/x-plectrify-new-module', JSON.stringify(payload));
    e.dataTransfer.setData('text/plain', plugin.name);
    // Offered to Settings' Hidden plugins card as well as to the rack. A bare
    // plugin is the only thing that can be hidden, and this type is how the card
    // tells one from a patch tile, whose drag is otherwise the same.
    e.dataTransfer.setData(HIDE_PLUGIN_DRAG_TYPE, hidePluginDragData(plugin));
    startDrag(payload);
  }

  // --- Custom order -------------------------------------------------------------

  /** Whether the open tab is Favourites in its custom order, where a tile can
      be dragged into place as well as onto the rack. */
  const reordering = $derived(storedOpen === 'favorites' && favoritesSort === 'custom');

  const favSort = new TileSort({
    keys: () => tree.favorites.keys,
    commit: (keys) => onSetTagState({ favoriteCustomOrder: keys }),
    reducedMotion: () => prefersReducedMotion.current,
  });
  onMount(() => () => favSort.destroy());

  /** The favourites as drawn: in the order a drag in progress shows, or the
      stored one. */
  const favItems = $derived.by(() => {
    const byKey = new Map(tree.favorites.items.map((item) => [item.key, item]));
    return favSort.order(tree.favorites.keys).flatMap((key) => byKey.get(key) ?? []);
  });

  /** Every tile drag begins here. While reordering, the drawer is held up so
      the grid stays under the tile; leaving the drawer lowers it as usual. */
  function startDrag(payload: { pluginId: string; patchId?: string; tone3000?: boolean }) {
    onDragStart(reordering ? { ...payload, holdDrawer: true } : payload);
  }
</script>

<div
  class={[
    'drawer-root relative flex min-h-0 flex-none [zoom:var(--ui-scale,1)] flex-col overflow-hidden rounded-t-xl border border-b-0',
    !resize.resizing && 'drawer-animate',
  ]}
  style:height="{resize.shownHeight}px"
  role="region"
  aria-label="Module drawer"
  {...drag.rootAttrs}
>
  <!-- The lid, and the resize band: it reports back the height it measures,
       which is exactly what a collapsed drawer is tall. -->
  <DrawerShelf
    shelfAttrs={resize.shelfAttrs}
    onResizeKeydown={resize.keydown}
    onMeasure={(px) => (resize.shelfHeight = px)}
    {collapsed}
    shownHeight={resize.shownHeight}
    tabs={{
      open: storedOpen,
      counts: {
        favorites: tree.favorites.total,
        patches: tree.patches.total,
        plugins: tree.plugins.total,
      },
      hits: tabHits,
      onSelect: selectBar,
    }}
    bind:filter={query}
    onFilterFocus={() => {
      if (collapsed) onSetCollapsed(false);
    }}
    sizeSwitch={{ value: pluginSize, onSelect: (size) => onSetPluginSize?.(size) }}
    formatToggle={showFormatToggle && legacyExtension
      ? { value: format, legacyExtension, onSelect: (next) => (formatChoice = next) }
      : undefined}
    {blacklisted}
    {onManageBlacklist}
    {scanLabel}
    {scanning}
    {onScan}
    tagRow={{ value: tagRow, onChange: setTagRow }}
    onEditTags={openTagNames.length > 0
      ? () => {
          if (collapsed) onSetCollapsed(false);
          editingTags = true;
        }
      : undefined}
  />

  <!-- Kept mounted while sunk so the height can animate between the shelf and
       the stored height — and so a drag whose source tile sits in here never
       loses its source node mid-gesture. inert only for the user's own
       collapse: while `lowered` a drag from in here is live, and making the
       source's ancestor inert mid-drag aborts the drag outright. It is the
       list alone, never the shelf: the header's controls are the reason the
       shelf stays. -->
  <!-- Under the lid, two parts: the tag row, which stays put, and the open
       tab's list, which scrolls beneath it and takes all the height left. -->
  <div class="relative flex min-h-0 flex-1 flex-col" bind:this={listEl} inert={collapsed}>
    <!-- How the open tab is narrowed: the tags as chips on the left (or, in
         edit mode, the tags to rename and delete), and on the right how many
         of the tab's items are showing — "n of total" with the way back while
         anything narrows it, since the plugin type chosen in the view menu
         does so out of sight. The chips show only when asked for in the view
         menu (Edit tags brings them up for as long as it lasts), so with them
         off the row is there only while that count has something to say. -->
    {#if chipsShown || editingTags || narrowed}
      <div class="tag-row flex flex-none items-center gap-4 px-3 pt-2.5 pb-1.5">
        {#if (chipsShown || editingTags) && openBarKey}
          <DrawerTagChips
            chips={tree[openBarKey].chips}
            allTags={openTagNames}
            editing={editingTags}
            onDone={() => (editingTags = false)}
            onToggle={toggleChip}
            onRename={renameTagEverywhere}
            onDelete={deleteTagEverywhere}
          />
        {/if}
        <!-- Said only while something narrows the tab: the total alone is
           already on the tab itself. -->
        {#if !editingTags && narrowed}
          <p
            class="ml-auto flex-none text-[length:var(--drawer-font-label)] whitespace-nowrap text-muted tabular-nums"
            role="status"
          >
            <span class="font-semibold text-ink">{openTree.count}</span>
            of {openTree.total}
            {noun(openTree.key, openTree.total)}
            <button
              type="button"
              class="ml-2 cursor-pointer font-semibold text-accent underline-offset-2 hover:underline"
              onclick={clearFilters}>Clear filters</button
            >
          </p>
        {/if}
      </div>
    {/if}

    <!-- A heading inside a bar: automatic, so nothing to open or close. A
         flattened bar has one heading with no label, and draws none. -->
    {#snippet heading(label: string, count: number, detail?: string, tone3000?: boolean)}
      {#if label}
        <h5
          class="flex items-center gap-1.5 pt-2 pb-1.5 text-[length:var(--drawer-font-label)] font-semibold tracking-[.06em] text-muted/80 uppercase"
        >
          {#if tone3000}
            <!-- The wordmark is the word: TONE3000's own name for itself
                 everywhere else they appear. Its alt text names it. -->
            <Tone3000Logo height={11} class="shrink-0" />
            <span class="truncate">· {detail}</span>
          {:else}
            <span class="truncate">{label}</span>
          {/if}
          <span class="ml-auto pl-2 font-medium tracking-normal tabular-nums opacity-75"
            >{count}</span
          >
        </h5>
      {/if}
    {/snippet}

    <!-- A card's tag menu (DrawerTagMenu), its trigger styled by `cls`. -->
    {#snippet cardTagMenu(subject: TagSubject, name: string, cls: string)}
      {@const vocabulary = subject.kind === 'patch' ? patchTagNames : pluginTagNames}
      <DrawerTagMenu
        {name}
        tags={tagsOf(subject, tagState)}
        favorite={isFavorite(subject, tagState)}
        allTags={vocabulary}
        counts={subject.kind === 'patch' ? patchTagCounts : pluginTagCounts}
        onAdd={(raw) => onSetTagState(addTag(subject, raw, tagState, vocabulary))}
        onRemove={(tag) => onSetTagState(removeTag(subject, tag, tagState))}
        onToggleFavorite={() => toggleFavorite(subject)}
        class={cls}
      />
    {/snippet}

    <!-- The tag button of a plugin entry, over it by `position` like the star
         beside it: shown on hover or focus, and while its menu is open. -->
    {#snippet pluginTagMenu(plugin: PluginInfo, position: string)}
      {@render cardTagMenu(
        pluginSubject(plugin),
        plugin.name,
        `absolute z-10 flex size-6 cursor-pointer items-center justify-center rounded-md bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] text-muted opacity-0 transition-opacity group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 hover:text-accent focus-visible:opacity-100 aria-expanded:opacity-100 ${position}`,
      )}
    {/snippet}

    <!-- The star of a plugin entry, over it by `position`: shown on hover or
         focus, and lit while the plugin is a favourite. A sibling of the
         draggable entry like the picture button, so pressing it never starts
         a drag. -->
    {#snippet pluginStar(plugin: PluginInfo, position: string)}
      {@const subject = pluginSubject(plugin)}
      {@const on = isFavorite(subject, tagState)}
      <button
        type="button"
        class={[
          'absolute z-10 flex size-6 cursor-pointer items-center justify-center rounded-md bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] transition-opacity group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 focus-visible:opacity-100',
          on ? 'text-hot' : 'text-muted opacity-0 hover:text-hot',
          position,
        ]}
        onclick={() => toggleFavorite(subject)}
        aria-pressed={on}
        aria-label={on ? `Unstar ${plugin.name}` : `Star ${plugin.name}`}
        {@attach tooltip(on ? 'Remove from Favourites' : 'Add to Favourites')}
      >
        <StarIcon size={14} weight={on ? 'fill' : 'regular'} />
      </button>
    {/snippet}

    <!-- The picture button of a plugin entry, placed over it by `position`.
         It sits beside the draggable entry rather than inside it (see the
         wrappers below), so it is offered without the entry's drag. -->
    {#snippet pluginPictureMenu(
      plugin: PluginInfo,
      picture: string | undefined,
      size: PictureSize | undefined,
      position: string,
    )}
      {#if onChoosePicture && onRemovePicture}
        <PluginPictureMenu
          pluginName={plugin.name}
          preview={picture ? drawnPicture(plugin, size, MENU_PREVIEW) : undefined}
          status={thumbnailStatusFor(thumbnails, plugin)}
          canCapture={pictureCapture && !!onCapturePicture}
          captureBusy={thumbnails.batch.running}
          onCapture={() => onCapturePicture?.(plugin)}
          onChoose={() => onChoosePicture(plugin)}
          onRemove={() => onRemovePicture(plugin)}
          class={['absolute z-10', position]}
        />
      {/if}
    {/snippet}

    {#snippet pluginChip(
      plugin: PluginInfo,
      picture: string | undefined,
      size: PictureSize | undefined,
    )}
      <span class="plugin-entry group/entry relative flex-none" role="listitem">
        <!-- The click opens the tag menu; the keyboard's way there is the
             tag button beside it, and the drag is the
             entry's real gesture. -->
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <span
          class={[
            'plugin-chip group flex cursor-grab items-center gap-1 rounded-lg border border-ink/20 bg-panel py-1 pr-2 pl-1 text-[length:var(--drawer-font-title)] text-ink/85 select-none hover:border-accent/60 hover:text-ink',
            revealedIds.has(plugin.id) && 'animate-reveal-pulse',
          ]}
          data-reveal-id={plugin.id}
          role="group"
          aria-label={plugin.name}
          draggable="true"
          ondragstart={(e) => startPluginDrag(e, plugin)}
          ondragend={onDragEnd}
          onclick={openTagMenu}
          {@attach tooltip(
            tagRow ? 'Drag to add or replace · click to tag' : 'Drag to add or replace',
            {
              image: picture,
              imageSize: size,
            },
          )}
        >
          <!-- The same grip every draggable thing in the drawer
               carries (see BrowseTone3000Tile, PatchTile): one
               mark that means "take hold of this". -->
          <DotsSixVerticalIcon
            size={14}
            weight="bold"
            class="flex-none text-muted opacity-60 transition-opacity group-hover:opacity-100"
            aria-hidden="true"
          />
          {#if picture}
            <!-- The plugin's own face, at a size that keeps the chip
               its usual height; the tooltip shows it large. Not
               draggable and not a hit target: the chip is what is
               dragged (see PatchTile on <img> drags). Drawn from the
               engine's smallest copy that is sharp here (drawerPicture.ts). -->
            <img
              src={drawnPicture(plugin, size, CHIP_PICTURE)}
              alt=""
              draggable="false"
              loading="lazy"
              decoding="async"
              class="pointer-events-none -my-0.5 h-5 w-[30px] flex-none rounded-[3px] object-cover ring-1 ring-ink/15"
            />
          {/if}
          {plugin.name}
          {#if isFavorite(pluginSubject(plugin), tagState)}
            <!-- Room for the star button, which sits over this end. -->
            <span class="w-5 flex-none" aria-hidden="true"></span>
          {/if}
          {#if plugin.format === 'legacy' && legacyExtension}
            <!-- The one thing that distinguishes a legacy plugin from
               a VST3 of the same name: what its file is called. -->
            <span
              class="ml-auto flex-none rounded-sm border border-ink/15 px-1 font-mono text-[.6rem] leading-[1.3] text-muted"
              >{legacyExtension}</span
            >
          {/if}
        </span>
        {@render pluginTagMenu(plugin, 'top-1/2 right-[3.6rem] -translate-y-1/2')}
        {@render pluginStar(plugin, 'top-1/2 right-8 -translate-y-1/2')}
        {@render pluginPictureMenu(plugin, picture, size, 'top-1/2 right-1 -translate-y-1/2')}
      </span>
    {/snippet}

    {#snippet pluginTile(
      plugin: PluginInfo,
      picture: string | undefined,
      size: PictureSize | undefined,
    )}
      {@const cover = patchCoverBox(pluginSize)!}
      {@const subject = pluginSubject(plugin)}
      {#snippet pictureAnchor(cls: string)}
        {@render pluginPictureMenu(plugin, picture, size, cls)}
      {/snippet}
      <!-- Drawn like a patch tile (PluginTile): the picture fills one box per
           size, the name on its scrim. The tooltip says what the tile is for,
           as the chip's does (issue #66); only medium adds the picture large,
           since large and xlarge already show it at that size. -->
      <PluginTile
        {plugin}
        size={pluginSize === 'small' ? 'medium' : pluginSize}
        picture={picture
          ? drawnPicture(plugin, size, { height: cover.height, minWidth: cover.width })
          : undefined}
        tooltipImage={pluginSize === 'medium' ? picture : undefined}
        tooltipImageSize={size}
        {legacyExtension}
        tags={tagsOf(subject, tagState)}
        favorite={isFavorite(subject, tagState)}
        onToggleFavorite={() => toggleFavorite(subject)}
        revealed={revealedIds.has(plugin.id)}
        clickToTag={tagRow}
        onDragStart={(e) => startPluginDrag(e, plugin)}
        {onDragEnd}
        pictureMenu={onChoosePicture && onRemovePicture ? pictureAnchor : undefined}
      >
        {#snippet tagMenu(cls)}
          {@render cardTagMenu(subject, plugin.name, cls)}
        {/snippet}
      </PluginTile>
    {/snippet}

    {#snippet patchEntry(patch: Patch)}
      {@const packageId = packageIdOf(patch)}
      {@const subject = patchSubject(patch)}
      <PatchTile
        {patch}
        pluginId={pluginIdByIdentity.get(pluginIdentityKey(patch.pluginName, patch.pluginFormat))}
        revealed={revealedIds.has(patch.id)}
        clickToTag={tagRow}
        pluginPicture={patchTilePicture(patch)}
        {rackPictures}
        size={pluginSize}
        onDragStart={startDrag}
        {onDragEnd}
        onRename={(name) => onRenamePatch(patch.id, name)}
        tags={tagsOf(subject, tagState)}
        favorite={isFavorite(subject, tagState)}
        onToggleFavorite={() => toggleFavorite(subject)}
        onSetLook={(look) => onSetPatchLook(patch.id, look)}
        onDelete={() => onDeletePatch(patch.id)}
        captureMissing={missingCaptures?.has(patch.id) ?? false}
        onRepair={() => onRepairPatch?.(patch.id)}
        onOpenTone={patch.tone3000?.url && onOpenToneUrl
          ? () => onOpenToneUrl(patch.tone3000!.url!)
          : undefined}
        onShowPackage={packageId && onShowPackage ? () => onShowPackage(packageId) : undefined}
      >
        {#snippet tagMenu(cls)}
          {@render cardTagMenu(subject, patchTitle(patch), cls)}
        {/snippet}
      </PatchTile>
    {/snippet}

    {#snippet patchEntries(items: Patch[])}
      {#each items as patch (patch.id)}
        {@render patchEntry(patch)}
      {/each}
    {/snippet}

    <!-- One plugin, as a chip at small and a tile above it. -->
    {#snippet pluginEntry(plugin: PluginInfo)}
      {@const picture = thumbnailFor(thumbnails, plugin)}
      {@const size = thumbnailSizeFor(thumbnails, plugin)}
      {#if pluginSize === 'small'}
        {@render pluginChip(plugin, picture, size)}
      {:else}
        {@render pluginTile(plugin, picture, size)}
      {/if}
    {/snippet}

    <!-- The way to more patches, first on the Patches tab: before every
         heading and kept through a search, since TONE3000 ask for a path to
         their catalogue from anywhere their tones are shown. -->
    {#snippet tone3000Card()}
      <BrowseTone3000Tile
        onOpen={onBrowseTone3000}
        {namPluginId}
        {onDragStart}
        {onDragEnd}
        revealed={browseRevealed}
        size={pluginSize}
      />
    {/snippet}

    {#snippet emptyBar(bar: DrawerBar<unknown>, message: string)}
      <p class="pt-1 pb-3 text-xs text-muted">
        {#if bar.total > 0}
          Nothing here matches.
        {:else}
          {message}
        {/if}
      </p>
    {/snippet}

    <!-- The open tab's list. Remounted per tab so each keeps its own scroll
         offset (keepScroll). -->
    {#key storedOpen}
      <!-- A frame for the list and what floats over it. -->
      <div class="relative flex min-h-0 flex-1 flex-col">
        <!-- Opaque, so the browser can scroll it on the compositor: at a device
             pixel ratio of 1, Chromium repaints a scroller with a translucent
             background on every frame to keep its text subpixel-antialiased.
             And its own stacking context (`isolate`): without one, WebKitGTK
             draws the scrollbar's thumb a header's height too low, or not at
             all, for the one frame in which a tile under the pointer starts or
             ends its hover fade, which while scrolling is most frames. -->
        <div
          class="isolate min-h-0 flex-1 overflow-y-auto bg-chrome-solid px-3 pb-3"
          role="tabpanel"
          aria-label={TAB_LABELS[storedOpen]}
          {@attach keepScroll(storedOpen)}
          {@attach favSort.area}
        >
          {#if storedOpen === 'favorites'}
            <!-- Everything starred, patches and plugins mixed in one grid in the
                 order chosen in its corner: a short list, drawn whole and
                 never skipped. -->
            {#if tree.favorites.items.length > 0}
              <div
                class="relative flex flex-wrap items-start gap-2 pt-3"
                role="list"
                {@attach favSort.list}
              >
                {#each favItems as item (item.key)}
                  <!-- In the custom order the tile in hand is drawn by
                       TileSort and its slot is the gap it will land in; the
                       others slide aside to open it. -->
                  <div
                    class={['fav-slot', favSort.dragKey === item.key && 'is-gap']}
                    data-sort-key={item.key}
                    role="presentation"
                    animate:flip={{
                      duration: prefersReducedMotion.current ? 0 : SORT_MS,
                      easing: cubicOut,
                    }}
                    ondragstart={(e) => {
                      if (reordering) favSort.start(e, item.key, e.currentTarget);
                    }}
                    ondragend={(e) => favSort.end(e)}
                  >
                    {#if item.kind === 'patch'}
                      {@render patchEntry(item.patch)}
                    {:else}
                      {@render pluginEntry(item.plugin)}
                    {/if}
                  </div>
                {/each}
              </div>
            {:else}
              <p class="pt-1 pb-3 text-xs text-muted">Nothing here matches.</p>
            {/if}
          {:else if storedOpen === 'patches'}
            {#each drawnPatches.headings as { heading: group, items }, i (group.key)}
              <section
                class="drawer-section"
                style:contain-intrinsic-height={sectionSize('patches', group.key, items.length)}
                style:min-height={sectionFloor(
                  'patches',
                  group.key,
                  items.length,
                  group.items.length,
                )}
              >
                {@render heading(
                  group.label,
                  group.items.length,
                  group.detail,
                  group.kind === 'tone3000',
                )}
                <div
                  class={['flex flex-wrap items-start gap-2', !group.label && 'pt-1']}
                  role="list"
                  {@attach measureSection('patches', group.key, items.length, group.items.length)}
                >
                  {#if i === 0}{@render tone3000Card()}{/if}
                  {@render patchEntries(items)}
                </div>
              </section>
            {:else}
              <div class="flex flex-wrap items-start gap-2 pt-1 pb-2">{@render tone3000Card()}</div>
              {@render emptyBar(
                tree.patches,
                'No patches yet. Save one from a module’s patch menu, get a tone from TONE3000, or install a pack from the Packages panel.',
              )}
            {/each}
          {:else}
            {#each drawnPlugins.headings as { heading: group, items } (group.key)}
              <section
                class="drawer-section"
                style:contain-intrinsic-height={sectionSize('plugins', group.key, items.length)}
                style:min-height={sectionFloor(
                  'plugins',
                  group.key,
                  items.length,
                  group.items.length,
                )}
              >
                {@render heading(group.label, group.items.length)}
                <div
                  class={['flex flex-wrap items-start gap-2', !group.label && 'pt-1']}
                  role="list"
                  {@attach measureSection('plugins', group.key, items.length, group.items.length)}
                >
                  {#each items as plugin (plugin.id)}
                    {@render pluginEntry(plugin)}
                  {/each}
                </div>
              </section>
            {:else}
              {#if plugins.length === 0}
                <!-- The one state where scanning is the drawer's first step, so
                     it is a button here rather than an item in the view menu. -->
                <div class="flex items-center gap-3 pt-1 pb-3 text-xs text-muted">
                  No plugins found yet. Scan for them, or install a starter set from the Packages
                  panel.
                  <button
                    type="button"
                    class="flex flex-none cursor-pointer items-center gap-1.5 rounded-md border border-[color:var(--chrome-control-border)] px-2.5 py-1 font-semibold text-ink hover:border-accent/60 disabled:cursor-default disabled:opacity-60"
                    disabled={scanning}
                    onclick={onScan}
                  >
                    <ArrowClockwiseIcon size={13} weight="bold" aria-hidden="true" />
                    {scanning ? 'Scanning…' : scanLabel}
                  </button>
                </div>
              {:else}
                {@render emptyBar(
                  tree.plugins,
                  'Every plugin is hidden. Bring them back under Settings → Hidden plugins.',
                )}
              {/if}
            {/each}
          {/if}
          {#if openBarKey && (openBarKey === 'patches' ? drawnPatches : drawnPlugins).more}
            <!-- Stands in for the sections still to be drawn, so the list is its
                 full length, and the scrollbar the right size, from the start. -->
            <div
              aria-hidden="true"
              style:height="{storedOpen === 'patches'
                ? undrawnHeight('patches', tree.patches.headings, drawnPatches.headings.length)
                : undrawnHeight('plugins', tree.plugins.headings, drawnPlugins.headings.length)}px"
            ></div>
          {/if}
          {#if searching}
            <!-- A search reads one tab at a time; this is the way across when
                 another one found something too. -->
            {#each otherTrees.filter((t) => t.count > 0) as other (other.key)}
              <p class="pt-3 text-xs text-muted">
                {other.count}
                {noun(other.key, other.count)}
                {other.count === 1 ? 'matches' : 'match'} too —
                <button
                  type="button"
                  class="cursor-pointer font-semibold text-accent underline-offset-2 hover:underline"
                  onclick={() => selectBar(other.key)}>show {TAB_LABELS[other.key]}</button
                >
              </p>
            {/each}
          {/if}
        </div>

        <!-- Favourites' order: floated over the list's top-right corner rather
             than given room of its own, so the tiles keep the full width and
             run underneath it (see FavoritesOrderSwitch). Outside the
             scroller, so it stays put while the list scrolls. It lets a drag
             through, so a tile can be dropped under it. -->
        {#if storedOpen === 'favorites' && tree.favorites.items.length > 0}
          <div
            class={[
              'absolute top-2 right-5 z-10',
              favSort.dragKey !== null && 'pointer-events-none',
            ]}
          >
            <FavoritesOrderSwitch value={favoritesSort} onSelect={onSetFavoritesSort} />
          </div>
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  /* Same chrome family as the toolbar and status bar: a hairline frame over
     the chrome wash, rounded at the top like a sheet rising from the
     status bar, so the drawer reads as app furniture rather than as part of
     the rack canvas it borders.

     The class is also a contract with DrawerResize, which reads the chrome
     zoom off this element by name — zoom does not inherit, so the shelf's own
     computed value is always 1. */
  .drawer-root {
    border-color: var(--edge-hair);
    background: var(--color-chrome-solid);
    /* Its own stacking context, so the tiles' z-indexed buttons stay inside it. */
    isolation: isolate;
    /* The drawer's whole type scale, four rungs, inherited by the tiles and
       badges rendered inside (PatchTile, Tone3000Badge, BrowseTone3000Tile).
       Each consumer carries a fallback for its life outside this root —
       Rack's drag ghost repeats the tile at these same sizes, while the
       module card's Tone3000Badge keeps its own smaller one. */
    --drawer-font-heading: 0.75rem; /* section headers */
    --drawer-font-title: 0.8rem; /* tile titles, plugin chips */
    --drawer-font-label: 0.7rem; /* badges, hints, secondary text */
    --drawer-font-micro: 0.6rem; /* knob labels */
    /* The accent as the drawer has it, resolved here: a tinted patch tile
       re-points --color-accent at its own colour, and its tag-menu ring must
       still be the app's. */
    --drawer-accent: var(--color-accent);
  }
  /* Light: the app's cards are pure white a step above the chrome, but in here
     the chips sit *on* that near-white chrome, where white-on-white leaves the
     borders doing all the work. A step below the chrome instead — same value
     as PatchTile's and BrowseTone3000Tile's light blocks, which only the
     tiles the user has not coloured take (a tinted tile keeps its own mix
     over the normal white panel). */
  :global(:root[data-theme='light']) .plugin-chip {
    --color-panel: rgb(238 242 247 / 0.94);
  }
  /* Drag-ghost fix, same as PatchTile: Chromium snapshots a dragged element
     without isolating it from its parent, so the chrome behind the rounded
     corners rides into the ghost as opaque squares. A no-op transform gives
     the chip its own paint layer and the ghost keeps its transparency. */
  .plugin-chip {
    transform: translate(0, 0);
  }

  /* Only the sections near the viewport are styled, laid out and painted; the
     rest stand in at their measured height, which is why a section is only
     skipped once it has one (measureSection). With 300 plugins that is most of
     the drawer, and what it saves is per frame while scrolling.
     content-visibility also clips paint at the section's edge, so the section
     reaches into the panel's side padding and below its last row, where a
     revealed or menu-open tile's ring spills, and gives the space back with
     negative margins. Not above: the heading is that room. */
  .drawer-section:global(.measured) {
    content-visibility: auto;
  }
  .drawer-section {
    margin-inline: -0.75rem;
    padding-inline: 0.75rem;
    margin-bottom: -0.75rem;
    padding-bottom: 0.75rem;
  }

  /* Its tag menu is open: the same ring PatchTile draws round a patch whose
     menu is. */
  .plugin-entry:has(:global([data-tag-menu][aria-expanded='true'])) .plugin-chip {
    box-shadow:
      0 0 0 2px var(--color-accent),
      0 0 0 4px color-mix(in srgb, var(--color-accent) 25%, transparent);
  }

  /* Click-collapse, keyboard steps and the reopen all tween; a live drag
     switches this off (see DrawerResize's `resizing`) so the edge tracks the
     pointer 1:1. */
  .drawer-animate {
    transition: height 0.2s ease;
  }
  @media (prefers-reduced-motion: reduce) {
    .drawer-animate {
      transition: none;
    }
  }

  /* The Favourites tab's custom order: a bar in the gap beside the tile a
     drop would land next to, and the tile being moved dimmed. */
  .fav-slot {
    position: relative;
    display: flex;
  }
  /* The gap a tile in hand will land in: its own size, drawn as a well. */
  .fav-slot.is-gap > :global(*) {
    opacity: 0;
  }
  .fav-slot.is-gap::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--color-ink) 4%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-ink) 12%, transparent);
    pointer-events: none;
  }
</style>
