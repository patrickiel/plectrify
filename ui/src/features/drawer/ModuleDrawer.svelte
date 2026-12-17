<script lang="ts">
  import { onMount, tick } from 'svelte';
  import {
    CaretRightIcon,
    DotsNineIcon,
    DotsSixVerticalIcon,
    GridNineIcon,
    PlugIcon,
    SquareIcon,
    SquaresFourIcon,
  } from 'phosphor-svelte';
  import { slide } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';
  import { prefersReducedMotion } from 'svelte/motion';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import type { ModuleStyleUpdate, PluginScanState } from '../../lib/engine/EngineBridge';
  import type {
    BlacklistedPlugin,
    DrawerPluginSize,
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
  import {
    PATCH_PICTURE_HEIGHT_PX,
    drawnPictureHeight,
    patchPictureWidth,
    type PictureBox,
  } from './drawerPicture';
  import { MAX_PICTURE_ASPECT, MIN_PICTURE_ASPECT } from '../module/cardPicture';
  import { devicePixelRatio } from '../../lib/devicePixels.svelte';
  import {
    HIDE_PLUGIN_DRAG_TYPE,
    hidePluginDragData,
    visiblePlugins,
  } from '../../lib/engine/hiddenPlugins';
  import type { CatalogueState } from '../../lib/engine/catalogue';
  import {
    isSectionOnBranch,
    packageDrawerItems,
    packageIdForPatch,
    parentSectionKey,
  } from '../../lib/engine/drawerGroups';
  import { DrawerDrag } from './drawerDrag.svelte';
  import {
    buildDrawerTree,
    firstSectionWith,
    isTone3000Root,
    isUncategorised,
    NO_SECTION,
    resolveOpenKey,
    type DrawerSection,
    type PatchNode,
    hasBothFormats,
    type DrawerFormatFilter,
  } from './drawerTree';
  import { onRevealRequest, type RevealRequest } from './reveal';
  import { DrawerResize } from './drawerResize.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import DrawerShelf from './DrawerShelf.svelte';
  import PatchTile from './PatchTile.svelte';
  import PluginPictureMenu from './PluginPictureMenu.svelte';
  import Tone3000Logo from '../tone3000/Tone3000Logo.svelte';

  /**
   * The edit-mode module drawer: everything a module can be made from, laid
   * out to be dragged onto the rack's insert points. One accordion list under
   * one filter — patch categories first (a patch is a ready-made module:
   * knobs, look and tone), then bare plugins bucketed by manufacturer.
   * Clicking a tile places nothing: the insert point is the user's to choose,
   * so a tile's one gesture is the drag.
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
    /** Plugins the user left out of the Plugins section (persisted app
        setting). Nothing else here is narrowed by it: `plugins` stays the whole
        library, so a patch tile for a hidden plugin still drags. */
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
    /** Key of the accordion section left open (persisted app setting). At
        most one section is open at a time — 'none' means all closed — and an
        empty or stale key falls back to the first section at render time
        rather than being migrated, so a rescan or a renamed category costs
        nothing. */
    openSection: string;
    onSetOpenSection: (key: string) => void;
    /** Maker headings in the Plugins section that are closed (persisted app
        setting). A filter shows every match whatever this says. */
    collapsedMakers: string[];
    onSetCollapsedMakers: (makers: string[]) => void;
    /** How large the Plugins section draws its plugins (persisted app
        setting): text chips, or tiles led by the plugin's picture. */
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
    /** A tile or chip drag left the drawer / ended. */
    onDragStart: (payload: { pluginId: string; patchId?: string; tone3000?: boolean }) => void;
    onDragEnd: () => void;
    onRenamePatch: (patchId: string, name: string) => void;
    /** Hand order per patch section (persisted app setting): section key →
        patch ids in display order. Written back through onReorderPatches when
        a reorder drag lands — in the section it started in, or in the one that
        adopted it on the way. */
    patchOrder: Record<string, string[]>;
    onReorderPatches: (sectionKey: string, patchIds: string[]) => void;
    /** File a patch under a heading. A drag that lands in another category
        reports this *and* onReorderPatches, in that order: one gesture says
        both which section the patch belongs to and where in it. */
    onSetPatchCategory: (patchId: string, category: string) => void;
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
    openSection,
    onSetOpenSection,
    collapsedMakers,
    onSetCollapsedMakers,
    pluginSize = 'medium',
    uiScale = 1,
    rackPictures = 'perModule',
    onSetPluginSize,
    maxHeight,
    lowered,
    onDragStart,
    onDragEnd,
    onRenamePatch,
    patchOrder,
    onReorderPatches,
    onSetPatchCategory,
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

  let filter = $state('');
  const filterActive = $derived(filter.trim() !== '');

  /** The bare plugins this drawer offers: the library minus what was hidden. */
  const shownPlugins = $derived(visiblePlugins(plugins, hiddenPlugins));

  /** The plugins section's format toggle. Offered only while the library holds
      both formats and this build loads the older one; otherwise it reads as
      'all' whatever was last chosen, so a rescan that drops the last .so
      plugin cannot leave the list filtered down to nothing. */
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

  /** Declared before `sunk`, which reads it. Props cross as getters and
      callbacks as wrappers — never captured values, which would freeze at
      construction. */
  const drag = new DrawerDrag({
    patches: () => patches,
    patchOrder: () => patchOrder,
    sections: () => tree.allSections,
    lowered: () => lowered,
    isOpen: (section) => isOpen(section),
    onSetOpenSection: (key) => onSetOpenSection(key),
    onSetPatchCategory: (patchId, category) => onSetPatchCategory(patchId, category),
    onReorderPatches: (sectionKey, patchIds) => onReorderPatches(sectionKey, patchIds),
    onRackDragEnd: () => onDragEnd(),
  });

  /** Down to the shelf, whether the user parked it there or a drag out of the
      drawer is holding it out of the way. A live reorder overrides the
      lowering: a rack drag converted mid-flight needs the list it is
      reordering back on screen, and Rack keeps `lowered` up until the drag
      ends. The user's own collapse is not overridden by either — that one
      they parked deliberately. */
  const sunk = $derived((collapsed || (lowered && !drag.dragBack)) && drag.reorder === null);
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

  /** Everything the list draws: the filtered patch tree, the uncategorised row
      hoisted out above it, the plugins section, and the depth-first flat view
      the reveal, the reorder lookup and the stale-key resolution walk. Built in
      one pure pass — see drawerTree.ts. */
  const tree = $derived(
    buildDrawerTree({
      patches,
      plugins: shownPlugins,
      packages: catalogue.items,
      filter,
      format,
      legacyExtension,
    }),
  );

  const effectiveOpenKey = $derived(resolveOpenKey(openSection, tree));

  /** Open means on the open branch: the stored key names the deepest open
      node, and every ancestor of it is open with it. A filter holds every
      surviving section open, because a match hidden behind a collapsed
      heading reads as no match at all; clicks while filtering persist nothing
      (see selectSection), so clearing the filter returns to the chosen one. */
  function isOpen(section: DrawerSection): boolean {
    if (filterActive) return true;
    const open = effectiveOpenKey;
    return open !== undefined && isSectionOnBranch(section.key, open);
  }

  /** A closed row opens (with its ancestors, by the rule above); an open one
      closes its branch, handing the open state back to its parent so the
      levels above stay where they were. */
  function selectSection(section: DrawerSection) {
    if (filterActive) return;
    if (!isOpen(section)) {
      onSetOpenSection(section.key);
      return;
    }
    onSetOpenSection(
      (section.kind === 'patches' ? parentSectionKey(section.path) : undefined) ?? NO_SECTION,
    );
  }

  /** Held open while filtering, for the reason `isOpen` gives. */
  function isMakerOpen(maker: string): boolean {
    return filterActive || !collapsedMakers.includes(maker);
  }

  function toggleMaker(maker: string) {
    if (filterActive) return;
    onSetCollapsedMakers(
      collapsedMakers.includes(maker)
        ? collapsedMakers.filter((m) => m !== maker)
        : [...collapsedMakers, maker],
    );
  }

  const sectionSlide = $derived({
    duration: prefersReducedMotion.current ? 0 : 130,
    easing: cubicOut,
  });

  /** FLIP for the tiles while a reorder drag shuffles them: the preview
      reads as tiles stepping aside rather than the list snapping between
      states. Also carries the settling after a drop, a rename's re-sort and
      a re-filed patch arriving in its new section, since all of them are the
      same keyed list changing order. */
  const tileFlip = $derived({
    duration: prefersReducedMotion.current ? 0 : 180,
    easing: cubicOut,
  });

  // --- Reveal ---------------------------------------------------------------
  // "Show me this in the drawer", asked by the Packages panel about a package
  // it has just installed and by a TONE3000 download about the patch it has
  // just produced (see reveal.ts). Everything between that request and the tile
  // being visible is this drawer's problem: the filter may be hiding it, its
  // section may be collapsed, the drawer itself may be collapsed, and the list
  // may be scrolled somewhere else entirely.

  /** The scrolling list, so a tile is looked up inside the drawer — Rack's
      drag ghost is a PatchTile too, and it carries the same patch id. */
  let listEl = $state<HTMLDivElement>();
  /** Ids drawn with the pulse right now; cleared once it has run its two. */
  let revealedIds = $state<ReadonlySet<string>>(new Set());
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  /** The same, for the shelf's TONE3000 tile, which has no id to be in that
      set: it is one tile in a fixed place rather than one of a list. */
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

  onMount(() => {
    const stop = onRevealRequest(async (request) => {
      // The TONE3000 tile is in the shelf, not in the list: nothing to resolve,
      // nothing to scroll to, and no section to open — raising the drawer is
      // the whole of it. (The tile survives a collapse, but a request to look
      // at the drawer that left it shut would be answering a different
      // question.)
      if (request.kind === 'browse') {
        if (collapsed) onSetCollapsed(false);
        browseRevealed = true;
        clearTimeout(browseTimer);
        browseTimer = setTimeout(() => (browseRevealed = false), REVEAL_MS);
        return;
      }

      const ids = await resolveReveal(request);
      if (ids.length === 0) return;

      // A filter would be hiding the very thing we were asked to show, and a
      // collapsed drawer shows nothing at all.
      filter = '';
      const wasCollapsed = collapsed;
      if (wasCollapsed) onSetCollapsed(false);

      // The sections list is derived from the filter just cleared. Strict
      // single-open means only one section can show the reveal: the first
      // (in list order) holding one of the ids — scrollToFirst lands the eye
      // there anyway, and the pulse marks the rest wherever they sit.
      await tick();
      const wanted = new Set(ids);
      const hit = firstSectionWith(tree.allSections, wanted);
      if (hit && hit.key !== effectiveOpenKey && !isUncategorised(hit)) onSetOpenSection(hit.key);
      // A closed maker group hides its plugins just as a closed section does.
      if (hit?.kind === 'plugins') {
        const hidden = hit.groups
          .filter(([, makerPlugins]) => makerPlugins.some((p) => wanted.has(p.id)))
          .map(([maker]) => maker);
        if (hidden.some((maker) => collapsedMakers.includes(maker)))
          onSetCollapsedMakers(collapsedMakers.filter((maker) => !hidden.includes(maker)));
      }
      revealedIds = wanted;

      // A section that was shut mounts its tiles behind a slide, and a drawer
      // that was collapsed is still growing back to its stored height, so
      // where the tile ends up is not known until both have played out.
      await tick();
      const settle = wasCollapsed && !prefersReducedMotion.current ? 220 : 20;
      setTimeout(() => scrollToFirst(ids), sectionSlide.duration + settle);

      clearTimeout(revealTimer);
      revealTimer = setTimeout(() => (revealedIds = new Set()), REVEAL_MS);
    });
    return () => {
      stop();
      clearTimeout(revealTimer);
      clearTimeout(browseTimer);
      // The drawer can be unmounted with an armed drag in flight (leaving
      // edit mode); the window must not keep the conversion listener.
      drag.destroy();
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

  /** The Plugins section's size switch, smallest first: the icon is the
      density of each — nine dots, nine cells, four squares, one. */
  const PLUGIN_SIZES = [
    { size: 'small', label: 'Small', icon: DotsNineIcon },
    { size: 'medium', label: 'Medium', icon: GridNineIcon },
    { size: 'large', label: 'Large', icon: SquaresFourIcon },
    { size: 'xlarge', label: 'Extra large', icon: SquareIcon },
  ] as const satisfies readonly { size: DrawerPluginSize; label: string; icon: unknown }[];

  /** Each tile size: its picture height, the width a picture may take at
      that height (¾ to 2½ times it — past that the picture is trimmed), the
      width of a tile with no picture (3:2), its placeholder icon, and the
      same height and minimum width in CSS pixels (`box`) for scaling the
      picture to what is drawn. */
  const TILE_SIZES = {
    medium: {
      height: 'h-[4.5rem]',
      width: 'min-w-14 max-w-44',
      empty: 'w-27',
      icon: 20,
      box: { height: 72, minWidth: 56 },
    },
    large: {
      height: 'h-32',
      width: 'min-w-24 max-w-80',
      empty: 'w-48',
      icon: 28,
      box: { height: 128, minWidth: 96 },
    },
    xlarge: {
      height: 'h-48',
      width: 'min-w-36 max-w-[30rem]',
      empty: 'w-72',
      icon: 36,
      box: { height: 192, minWidth: 144 },
    },
  } as const;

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

  /** The plugin picture a patch tile draws beside its knob grid (issue #90):
      the patch's plugin's, by the same name + format identity the card the
      drop creates uses, at the copy that covers its box at this scale. */
  function patchTilePicture(patch: Patch) {
    const plugin = { name: patch.pluginName, format: patch.pluginFormat };
    const picture = pluginPictureFor(thumbnails, plugin);
    if (!picture) return undefined;
    const width = patchPictureWidth(picture.size, MIN_PICTURE_ASPECT, MAX_PICTURE_ASPECT);
    const box: PictureBox = { height: PATCH_PICTURE_HEIGHT_PX, minWidth: width };
    const height = drawnPictureHeight(
      picture.size ?? { width: 600, height: 400 },
      box,
      pictureScale,
    );
    return { src: pictureCopyFor(picture, height), width };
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
    onDragStart(payload);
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
    bind:filter
    onFilterFocus={() => {
      if (collapsed) onSetCollapsed(false);
    }}
    formatToggle={showFormatToggle && legacyExtension
      ? { value: format, legacyExtension, onSelect: (next) => (formatChoice = next) }
      : undefined}
    {blacklisted}
    {onManageBlacklist}
    {scanLabel}
    {scanning}
    {onScan}
    {onBrowseTone3000}
    {namPluginId}
    {onDragStart}
    {onDragEnd}
    {browseRevealed}
  />

  <!-- Kept mounted while sunk so the height can animate between the shelf and
       the stored height — and so a drag whose source tile sits in here never
       loses its source node mid-gesture. inert only for the user's own
       collapse: while `lowered` a drag from in here is live, and making the
       source's ancestor inert mid-drag aborts the drag outright. It is the
       list alone, never the shelf: the header's controls are the reason the
       shelf stays. -->
  <div class="relative min-h-0 flex-1 overflow-y-auto pb-3" bind:this={listEl} inert={collapsed}>
    {#snippet patchEntries(section: PatchNode)}
      {#each drag.orderedEntries(section) as entry (entry.patch.id)}
        {@const packageId = packageIdOf(entry.patch)}
        <!-- The wrapper exists for animate:flip, which only rides the
             immediate element child of a keyed each. It dims the tile in hand
             so the preview shows the slot the drop would take. -->
        <div
          animate:flip={tileFlip}
          role="presentation"
          class={[
            'flex-none',
            drag.reorder?.patchId === entry.patch.id &&
              'opacity-40 transition-opacity duration-120',
          ]}
        >
          <PatchTile
            patch={entry.patch}
            pluginId={pluginIdByIdentity.get(
              pluginIdentityKey(entry.patch.pluginName, entry.patch.pluginFormat),
            )}
            revealed={revealedIds.has(entry.patch.id)}
            pluginPicture={patchTilePicture(entry.patch)}
            {rackPictures}
            onDragStart={(payload) => {
              // A plain drag leaves for the rack, but stays armed for the
              // mid-drag conversion — coming back over the drawer.
              drag.armPlainDrag(section.key, entry.patch.id, !filterActive);
              onDragStart(payload);
            }}
            onDragEnd={() => drag.endPlainDrag()}
            onReorderStart={filterActive
              ? undefined
              : () => drag.startReorder(section.key, entry.patch.id)}
            onReorderEnd={() => drag.endReorder()}
            onRename={(name) => onRenamePatch(entry.patch.id, name)}
            onSetCategory={(category) => onSetPatchCategory(entry.patch.id, category)}
            onSetLook={(look) => onSetPatchLook(entry.patch.id, look)}
            onDelete={() => onDeletePatch(entry.patch.id)}
            captureMissing={missingCaptures?.has(entry.patch.id) ?? false}
            onRepair={() => onRepairPatch?.(entry.patch.id)}
            onOpenTone={entry.patch.tone3000?.url && onOpenToneUrl
              ? () => onOpenToneUrl(entry.patch.tone3000!.url!)
              : undefined}
            onShowPackage={packageId && onShowPackage ? () => onShowPackage(packageId) : undefined}
          />
        </div>
      {/each}
    {/snippet}

    <!-- The uncategorised patches, resolved in place: no heading, no
           accordion, always visible above the sections. The container still
           carries the section's reorder/refile handlers, so dragging within
           the row reorders it, and a drag carried in from a section is adopted
           here exactly as it would be by any other — the drop un-files the
           patch and places it in the row in one go. -->
    {#if tree.uncategorised}
      {@const section = tree.uncategorised}
      <div
        class={[
          'flex flex-wrap items-start gap-2 border-b border-[var(--edge-hair)] px-3 pt-2.5 pb-2.5',
          drag.refileKey === section.key && 'refile-target',
        ]}
        role="list"
        ondragover={(e) => drag.reorderOver(e, section)}
        ondragleave={() => drag.refileLeave(section)}
        ondrop={(e) => drag.reorderDrop(e, section)}
      >
        {@render patchEntries(section)}
      </div>
    {/if}

    <!-- Shared by the patch rows and the Plugins section. `refile` carries the
         drop handlers a patch row needs and is left off the Plugins one, which
         nothing can be filed into. A snippet rather than a component: the
         `.refile-target` rule below also dresses the uncategorised row, and one
         scoped selector cannot span two components. -->
    {#snippet sectionHeader(
      section: DrawerSection,
      depth: number,
      open: boolean,
      refile?: HTMLButtonAttributes,
    )}
      <h4>
        <button
          type="button"
          class={[
            'flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-[length:var(--drawer-font-heading)] font-semibold tracking-[.06em] text-muted uppercase transition-colors duration-120 hover:text-[color-mix(in_srgb,var(--color-ink)_80%,transparent)]',
            open && 'text-[color-mix(in_srgb,var(--color-ink)_80%,transparent)]',
            drag.refileKey === section.key && 'refile-target',
          ]}
          style:padding-left={depth > 0 ? `${0.75 + depth * 0.75}rem` : undefined}
          onclick={() => selectSection(section)}
          aria-expanded={open}
          {...refile}
        >
          <CaretRightIcon
            size={11}
            weight="bold"
            class={[
              'flex-none transition-[rotate] duration-130 ease-[cubic-bezier(.25,.8,.25,1)]',
              open && 'rotate-90',
            ]}
          />
          {#if isTone3000Root(section, depth)}
            <!-- The wordmark is the title: its own alt text names the
                   section, so the button reads the same to a screen reader
                   as every other heading does. -->
            <Tone3000Logo height={12} class="shrink-0" />
          {:else}
            <span class="truncate">{section.title}</span>
          {/if}
          <span class="ml-auto pl-2 font-medium tracking-normal tabular-nums opacity-75"
            >{section.count}</span
          >
        </button>
      </h4>
    {/snippet}

    <!-- The picture button of a plugin entry, placed over it by `position`.
         It sits beside the draggable entry rather than inside it (see the
         wrappers below), so it is offered without the entry's drag. -->
    {#snippet pictureMenu(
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
      <span class="group/entry relative flex-none" role="listitem">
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
          {@attach tooltip('Drag to add or replace', { image: picture })}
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
          {#if plugin.format === 'legacy' && legacyExtension}
            <!-- The one thing that distinguishes a legacy plugin from
               a VST3 of the same name: what its file is called. -->
            <span
              class="ml-auto flex-none rounded-sm border border-ink/15 px-1 font-mono text-[.6rem] leading-[1.3] text-muted"
              >{legacyExtension}</span
            >
          {/if}
        </span>
        {@render pictureMenu(plugin, picture, size, 'top-1/2 right-1 -translate-y-1/2')}
      </span>
    {/snippet}

    {#snippet pluginTile(
      plugin: PluginInfo,
      picture: string | undefined,
      size: PictureSize | undefined,
    )}
      {@const tile = TILE_SIZES[pluginSize === 'small' ? 'medium' : pluginSize]}
      <!-- The plugin led by its picture. Every tile in a size is one height and
           as wide as its picture is at that height, so a wide equaliser and a
           narrow pedal both show whole rather than cropped to one frame — only
           an extreme shape is trimmed, at the size's min and max widths. The
           name row takes its width from the picture (w-0 min-w-full) and is
           cut short rather than wrapped. The tooltip says what the tile is
           for, as the chip's does (issue #66); only medium adds the picture
           large, since large and xlarge already show it at that size. A
           plugin with no picture yet keeps a 3:2 tile with a quiet placeholder. -->
      <span class="group/entry relative inline-flex flex-none" role="listitem">
        <span
          class={[
            'plugin-chip group inline-flex flex-col overflow-hidden rounded-lg border border-ink/20 bg-panel text-[length:var(--drawer-font-title)] text-ink/85 select-none hover:border-accent/60 hover:text-ink',
            revealedIds.has(plugin.id) && 'animate-reveal-pulse',
          ]}
          data-reveal-id={plugin.id}
          role="group"
          aria-label={plugin.name}
          draggable="true"
          ondragstart={(e) => startPluginDrag(e, plugin)}
          ondragend={onDragEnd}
          {@attach tooltip('Drag to add or replace', {
            image: pluginSize === 'medium' ? picture : undefined,
          })}
        >
          <span
            class={[
              'flex flex-none items-center justify-center border-b border-ink/10 bg-ink/5',
              tile.height,
            ]}
          >
            {#if picture}
              <!-- Each tile has its own picture's shape. Its width and height
                 are the size the engine sent, which the browser lays the tile
                 out by before the lazy picture has loaded, so nothing moves
                 when it arrives. -->
              <img
                src={drawnPicture(plugin, size, tile.box)}
                width={size?.width}
                height={size?.height}
                alt=""
                draggable="false"
                loading="lazy"
                decoding="async"
                class={['pointer-events-none h-full w-auto object-cover', tile.width]}
              />
            {:else}
              <span class={['flex h-full items-center justify-center', tile.empty]}>
                <PlugIcon size={tile.icon} class="text-muted opacity-35" aria-hidden="true" />
              </span>
            {/if}
          </span>
          <span class="flex w-0 min-w-full items-center gap-1 py-1 pr-2 pl-1">
            <DotsSixVerticalIcon
              size={14}
              weight="bold"
              class="flex-none text-muted opacity-60 transition-opacity group-hover:opacity-100"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate">{plugin.name}</span>
            {#if plugin.format === 'legacy' && legacyExtension}
              <span
                class="flex-none rounded-sm border border-ink/15 px-1 font-mono text-[.6rem] leading-[1.3] text-muted"
                >{legacyExtension}</span
              >
            {/if}
          </span>
        </span>
        {@render pictureMenu(plugin, picture, size, 'top-1 right-1')}
      </span>
    {/snippet}

    {#snippet patchNodeRow(node: PatchNode, depth: number)}
      {@const open = isOpen(node)}
      <!-- Only a top-level row is ruled off: the hairlines divide the drawer's
           categories, and repeating them inside one would draw the subsections
           as a second list rather than as part of it. -->
      <section
        class={depth === 0 ? 'border-t border-[var(--edge-hair)] first:border-t-0' : undefined}
      >
        {@render sectionHeader(node, depth, open, {
          ondragover: (e) => drag.refileOver(e, node),
          ondragleave: () => drag.refileLeave(node),
          ondrop: (e) => drag.refileDrop(e, node),
        })}
        {#if open}
          <div transition:slide={sectionSlide}>
            {#if node.entries.length > 0}
              <div
                class="flex flex-wrap items-start gap-2 px-3 pt-0.5 pb-2"
                style:padding-left={depth > 0 ? `${0.75 + depth * 0.75}rem` : undefined}
                role="list"
                ondragover={(e) => drag.reorderOver(e, node)}
                ondragleave={() => drag.refileLeave(node)}
                ondrop={(e) => drag.reorderDrop(e, node)}
              >
                {@render patchEntries(node)}
              </div>
            {/if}
            {#each node.children as child (child.key)}
              {@render patchNodeRow(child, depth + 1)}
            {/each}
          </div>
        {/if}
      </section>
    {/snippet}

    {#each tree.treeRoots as node (node.key)}
      {@render patchNodeRow(node, 0)}
    {/each}

    {#if tree.pluginsSection}
      {@const section = tree.pluginsSection}
      {@const open = isOpen(section)}
      <section class="border-t border-[var(--edge-hair)] first:border-t-0">
        <!-- The size switch sits beside the header rather than in it: the
             header is one button that opens the section, and a control cannot
             live inside another. Only while open — sizing a closed list is a
             choice with nothing to see. -->
        <div class="flex items-center">
          <div class="min-w-0 flex-1">{@render sectionHeader(section, 0, open)}</div>
          {#if open && onSetPluginSize}
            <div class="mr-2 flex flex-none gap-0.5" role="radiogroup" aria-label="Plugin size">
              {#each PLUGIN_SIZES as option (option.size)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={pluginSize === option.size}
                  aria-label={option.label}
                  class={[
                    'cursor-pointer rounded p-1 transition-colors',
                    pluginSize === option.size
                      ? 'bg-accent/15 text-accent'
                      : 'text-muted hover:bg-ink/10 hover:text-ink',
                  ]}
                  onclick={() => onSetPluginSize(option.size)}
                  {@attach tooltip(option.label)}
                >
                  <option.icon size={13} weight="bold" aria-hidden="true" />
                </button>
              {/each}
            </div>
          {/if}
        </div>
        {#if open}
          <div class="flex flex-col px-3 pt-0.5 pb-2" transition:slide={sectionSlide}>
            {#each section.groups as [maker, makerPlugins] (maker)}
              {@const makerOpen = isMakerOpen(maker)}
              <div class="pt-1 first:pt-0">
                <h5>
                  <button
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-1.5 pt-1 pb-1.5 text-left text-[length:var(--drawer-font-label)] font-semibold tracking-[.06em] text-muted/80 uppercase transition-colors duration-120 hover:text-[color-mix(in_srgb,var(--color-ink)_80%,transparent)]"
                    onclick={() => toggleMaker(maker)}
                    aria-expanded={makerOpen}
                  >
                    <CaretRightIcon
                      size={10}
                      weight="bold"
                      class={[
                        'flex-none transition-[rotate] duration-130 ease-[cubic-bezier(.25,.8,.25,1)]',
                        makerOpen && 'rotate-90',
                      ]}
                    />
                    <span class="truncate">{maker}</span>
                    <span class="ml-auto pl-2 font-medium tracking-normal tabular-nums opacity-75"
                      >{makerPlugins.length}</span
                    >
                  </button>
                </h5>
                {#if makerOpen}
                  <div
                    class="flex flex-wrap items-start gap-2"
                    role="list"
                    transition:slide={sectionSlide}
                  >
                    {#each makerPlugins as plugin (plugin.id)}
                      {@const picture = thumbnailFor(thumbnails, plugin)}
                      {@const size = thumbnailSizeFor(thumbnails, plugin)}
                      {#if pluginSize === 'small'}
                        {@render pluginChip(plugin, picture, size)}
                      {:else}
                        {@render pluginTile(plugin, picture, size)}
                      {/if}
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if tree.allSections.length === 0}
      <p class="px-3 py-4 text-xs text-muted">
        {#if filterActive}
          No matches.
        {:else if plugins.length === 0}
          No plugins found. Scan for plugins, or install a starter set from the Packages panel.
        {:else if shownPlugins.length === 0}
          Every plugin is hidden. Bring them back under Settings → Hidden plugins.
        {:else}
          Nothing here yet. Save a patch from a module's patch menu, or install one from the
          Packages panel.
        {/if}
      </p>
    {/if}
  </div>
</div>

<style>
  /* Same chrome family as the toolbar and status bar: a hairline frame over
     a blurred panel wash, rounded at the top like a sheet rising from the
     status bar, so the drawer reads as app furniture rather than as part of
     the rack canvas it borders.

     The class is also a contract with DrawerResize, which reads the chrome
     zoom off this element by name — zoom does not inherit, so the shelf's own
     computed value is always 1. */
  .drawer-root {
    border-color: var(--edge-hair);
    background: var(--color-chrome);
    backdrop-filter: blur(24px);
    /* The drawer's whole type scale, four rungs, inherited by the tiles and
       badges rendered inside (PatchTile, Tone3000Badge, BrowseTone3000Tile).
       Each consumer carries a fallback for its life outside this root —
       Rack's drag ghost repeats the tile at these same sizes, while the
       module card's Tone3000Badge keeps its own smaller one. */
    --drawer-font-heading: 0.75rem; /* section headers */
    --drawer-font-title: 0.8rem; /* tile titles, plugin chips */
    --drawer-font-label: 0.7rem; /* badges, hints, secondary text */
    --drawer-font-micro: 0.6rem; /* knob labels */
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

  /* The section a reorder drag would file the patch under if released now: the
     same accent language as every drop zone, on the header so a closed section
     answers as well as an open one — and it stays lit once that section has
     adopted the drag, so the heading above the tiles stepping aside says which
     category they belong to. Also on the uncategorised row itself, which has
     no header. Element+class so it outranks the header's own
     text-colour utilities without an !important. (Both are drawn by this
     component — the header is a snippet, not a child — so one scoped rule
     reaches them.) */
  button.refile-target,
  div.refile-target {
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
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
</style>
