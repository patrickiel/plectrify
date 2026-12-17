<script lang="ts">
  import {
    DotsSixVerticalIcon,
    PaletteIcon,
    PencilSimpleIcon,
    TagIcon,
    TrashIcon,
  } from 'phosphor-svelte';
  import type { DrawerPluginSize, Patch, RackPictures } from '../../lib/engine/types';
  import { showsCardPicture } from '../module/cardPicture';
  import { DRAWER_PICTURE_HEIGHTS, TONE_PHOTO_ASPECT } from './drawerPicture';

  /** The narrowest cap on a TONE3000 tile's width, in CSS pixels (see
      artworkBox). */
  const TONE_TILE_MIN_CAP = 176;
  import { applyLookChange, type LookChange } from '../../lib/engine/moduleAppearance';
  import Popover from '../../lib/components/Popover.svelte';
  import LookPicker from '../module/LookPicker.svelte';
  import ModuleGlyph from '../../lib/components/icons/ModuleGlyph.svelte';
  import { ROWS, cellOf, normalizePositions } from '../../lib/engine/knobLayout';
  import { patchTitleOverride } from '../../lib/engine/patches';
  import InlineRenameInput from '../../lib/components/InlineRenameInput.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import Tone3000Badge from '../tone3000/Tone3000Badge.svelte';

  /**
   * One patch in the module drawer, drawn as a miniature of the module card
   * it will produce: the patch's accent colour, its title, and its knob
   * layout. Purely presentational — the full ModuleCard is interactive down
   * to every knob, and none of that belongs in a picker tile.
   *
   * Knob indicators sit at a fixed neutral position on purpose: a patch's
   * values live inside the plugin's opaque state blob, which the UI never
   * sees, so the tile shows the layout and makes no claim about the values.
   *
   * A TONE3000 patch shows its **tone's photograph** instead of that knob
   * grid. Every one of them is the same plugin with the same six knobs in the
   * same places, so the layout preview distinguishes nothing — while the
   * picture of the amp is the whole reason someone reaches for one of these
   * over another. Attribution stays below it either way, and a patch whose
   * artwork will not load falls back to the knob grid rather than to a hole.
   *
   * Every other patch shows its **plugin's picture** to the left of the knob
   * grid (issue #90), as the card the drop creates shows it above its
   * controls — which also says, at a glance, which plugin the patch is for.
   * It follows the card's rule for whether it shows (the patch's own Picture
   * choice, overridden by Settings → Rack pictures), and a plugin with no
   * picture, or one that will not load, leaves the tile as it always was.
   */
  interface Props {
    patch: Patch;
    /** The id to instantiate when this tile is dropped, or undefined when
        the patch's plugin is not installed — the tile then renders dimmed
        and refuses the drag, since dropping it could create nothing. */
    pluginId?: string;
    /** Pulse: the drawer was asked to show this patch (see reveal.ts). The
        drawer owns how long it lasts — the tile only draws it. */
    revealed?: boolean;
    /** The patch's plugin's picture, when it has one and the drawer's size
        shows one: the copy to draw and the box to draw it in (the drawer picks
        all three, see drawerPicture.ts). Keyed by name + format, so a dimmed
        tile has one too. */
    pluginPicture?: { src: string; width: number; height: number };
    /** The drawer's size (`AppSettings.drawerPluginSize`, its View menu).
        Small is names only: no knob preview, picture or photo, just the header
        (and a TONE3000 tone's credit). Above it a tone's photo grows with
        each step. The plugin
        picture's size arrives already sized in `pluginPicture`. */
    size?: DrawerPluginSize;
    /** `AppSettings.rackPictures`, which decides with the patch's own choice
        whether the picture shows — the same rule as the card's. */
    rackPictures?: RackPictures;
    /** A drag left this tile; Rack owns the in-flight state, because the
        payload in dataTransfer is unreadable until the drop lands. */
    onDragStart?: (payload: { pluginId: string; patchId: string }) => void;
    onDragEnd?: () => void;
    onRename?: (name: string) => void;
    /** Set ('' clears) the drawer heading this patch files under. */
    onSetCategory?: (category: string) => void;
    /** Change the patch's look — colour, style, icon, texture, picture —
        without loading it and without recapturing its tone (issue #91). A
        `null` field asks for the default outright, so loading the patch clears
        it on the card. Absent leaves the tile with no Look button. */
    onSetLook?: (look: LookChange) => void;
    onDelete?: () => void;
    /** This patch's TONE3000 capture is not on disk. Reported by the engine,
        never derived — only it knows what is actually there. */
    captureMissing?: boolean;
    /** Fetch the capture again and repoint the patch at this machine's copy. */
    onRepair?: () => void;
    /** Open this tone's page on TONE3000 — the T3K mark's one action. Absent
        (a patch with no tone, or no url recorded) leaves the mark inert. */
    onOpenTone?: () => void;
    /** Show the package this patch was installed with — the **Pack** badge's
        one action. Absent (a patch the user saved, or a pack whose package is
        not in the catalogue this build fetched) leaves the badge a plain
        label, which is what it always was. */
    onShowPackage?: () => void;
    /** A drag left this tile that can only ever be the drawer's own reorder,
        never a rack drag — which is a dimmed tile's, since it has no plugin
        to build a module from. An installed tile's drag leaves as the rack's
        and is converted, if at all, by the drawer. Absent, a dimmed tile is
        not draggable at all. */
    onReorderStart?: () => void;
    /** That reorder drag ended (dropped or not); the plain drag's end still
        reports through onDragEnd. */
    onReorderEnd?: () => void;
  }

  let {
    patch,
    pluginId,
    revealed = false,
    pluginPicture,
    rackPictures = 'perModule',
    size = 'medium',
    onDragStart,
    onDragEnd,
    onRename,
    onSetCategory,
    onSetLook,
    onDelete,
    captureMissing = false,
    onRepair,
    onOpenTone,
    onShowPackage,
    onReorderStart,
    onReorderEnd,
  }: Props = $props();

  /** Mirror the module card's grid at most this many columns wide; a tile is
      a preview, not the card, so a sprawling layout is clipped with a +N. */
  const MAX_COLS = 4;

  let renaming = $state(false);
  let editingCategory = $state(false);
  /** The Look popover is open. Holds the edit cluster revealed: the pointer is
      over the popover, not the tile, and the button it was opened from should
      not fade out from under the panel it anchors. */
  let lookOpen = $state(false);
  /** The look option hovered or focused in that popover (LookPicker reports
      it), worn by the tile until the pointer moves on — the same preview the
      card gives its own Appearance page. Reset whenever the popover opens or
      closes, since the option under the pointer unmounts with the panel and
      its pointerleave never arrives: a writable derived, like the card's. */
  let lookPreview = $derived.by((): LookChange => {
    void lookOpen;
    return {};
  });
  /** What the tile draws: the patch's look with any preview over it. A `null`
      in the patch (the default, asked for outright) draws as the default. */
  const shown = $derived(applyLookChange(patch, lookPreview));
  /** The tile's size, frozen while an inline editor is open. The tile is
      sized by its content (`w-fit`), and both editors change that content —
      the rename input carries an input's ~20-character intrinsic width, and
      the category editor replaces the whole preview — so without the freeze
      the tile jumps the moment editing starts and shoves its neighbours
      around. Measured in layout pixels (offsetWidth is blind to the chrome
      zoom), released when the editor closes so a committed rename may size
      the tile honestly. */
  let editSize = $state<{ width: number; height: number } | null>(null);

  function freezeSize() {
    editSize = tileEl ? { width: tileEl.offsetWidth, height: tileEl.offsetHeight } : null;
  }
  /** The artwork is a remote image on TONE3000's CDN, so it can simply not
      arrive — offline, or a tone taken down. One flag, and the tile goes back
      to being an ordinary patch tile. */
  let artworkFailed = $state(false);

  /** The drawer's names-only size: the tile is its header (and a tone's
      credit), with no preview at all. */
  const compact = $derived(size === 'small');

  const artwork = $derived(artworkFailed || compact ? undefined : patch.tone3000?.imageUrl);

  /** The TONE3000 photo's box: as tall as every other picture in the drawer
      at this size (a plugin tile's), and at least as wide as the photo's wide
      shape. The tile may grow past that to `TONE_TILE_MIN_CAP` — a plugin
      tile's widest at medium — so the tone's credit line stays whole, and the
      photo then fills the tile's width; the title is cut short rather than
      widening it further. */
  const artworkBox = $derived.by(() => {
    const height = DRAWER_PICTURE_HEIGHTS[size] ?? 0;
    const width = Math.round(height * TONE_PHOTO_ASPECT);
    return { height, width, cap: Math.max(width, TONE_TILE_MIN_CAP) };
  });

  /** The plugin picture failed to load; reset when a different copy is
      handed in (a retake, or another zoom), which may well arrive. */
  let pictureFailed = $derived.by(() => {
    void pluginPicture?.src;
    return false;
  });
  /** The plugin picture to draw, if any. Reads the previewed look, so hovering
      Show or Hide in the Look popover shows the difference on the tile. */
  const picture = $derived(
    pluginPicture && !pictureFailed && showsCardPicture(shown.picture, rackPictures)
      ? pluginPicture
      : undefined,
  );

  /** Draggable for either gesture: the plain drag needs an installed plugin
      (dropping it could otherwise create nothing), while a reorder is about
      the tile's place in the drawer and works for a dimmed tile too —
      startDrag sorts out which one a given drag is. */
  const draggable = $derived(
    (pluginId !== undefined || onReorderStart !== undefined) && !renaming && !editingCategory,
  );
  /** True while the current drag is the drawer's reorder rather than a rack
      drag, so dragend reports to the right owner. */
  let reorderDrag = false;

  /** The tile element, so the whole tile is always what follows the cursor —
      see startDrag. */
  let tileEl = $state<HTMLElement>();
  // patchTitleOverride, not a bare displayName read: a TONE3000 patch's stored
  // displayName is whatever the sealed card was called when it was saved — the
  // tone's title, as often as not — while its own name is the one the user gave
  // it. The tile must show the same title loading the patch would put on the card.
  const title = $derived(patchTitleOverride(patch) ?? patch.name);

  /** The knobs on the same sparse column-major grid the module card renders
      (see knobLayout.ts) — a patch's identity is partly *where* its knobs sit,
      so the tile keeps every cell, including the empty ones. */
  const layout = $derived.by(() => {
    const knobs = normalizePositions(patch.knobs);
    const shown = knobs.filter((k) => cellOf(k.pos ?? 0).col < MAX_COLS);
    const cols = shown.length ? Math.max(...shown.map((k) => cellOf(k.pos ?? 0).col)) + 1 : 0;
    return { shown, cols, hidden: knobs.length - shown.length };
  });

  function startDrag(e: DragEvent) {
    if (!draggable || !e.dataTransfer) return;
    if (pluginId === undefined) {
      // A dimmed tile has no plugin to build a module from, so its drag can
      // only ever be the drawer's own reorder — and a distinct payload type
      // keeps the rack's drop zones from seeing it at all. Every other tile
      // leaves as a rack drag and becomes a reorder only by being carried
      // back over the drawer (see drawerDrag.svelte.ts).
      if (!onReorderStart) {
        e.preventDefault();
        return;
      }
      reorderDrag = true;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-plectrify-drawer-reorder', patch.id);
      e.dataTransfer.setData('text/plain', patch.name);
      if (tileEl) {
        const rect = tileEl.getBoundingClientRect();
        e.dataTransfer.setDragImage(tileEl, e.clientX - rect.left, e.clientY - rect.top);
      }
      onReorderStart();
      return;
    }
    reorderDrag = false;
    // copyMove, not copy, wherever the mid-drag reorder conversion is on the
    // table: the converted drag sets its drop effect to `move`, and a drag
    // whose effectAllowed excludes it has its drop refused — the reorder
    // would preview and then snap back on release.
    e.dataTransfer.effectAllowed = onReorderStart ? 'copyMove' : 'copy';
    // The custom type keeps anything that is not a rack drop zone from
    // interpreting the payload; text/plain is the Firefox-compatible minimum
    // that makes the drag real.
    const payload = { pluginId, patchId: patch.id };
    e.dataTransfer.setData('application/x-plectrify-new-module', JSON.stringify(payload));
    e.dataTransfer.setData('text/plain', patch.name);
    // A TONE3000 tile's artwork is an <img>, which the browser treats as a drag
    // source of its own — grabbing the tile by the picture would otherwise drag
    // the picture alone. Naming the tile makes the ghost the whole tile wherever
    // it was taken hold of, and the offset keeps it under the cursor rather than
    // jumping to a corner.
    if (tileEl) {
      const rect = tileEl.getBoundingClientRect();
      e.dataTransfer.setDragImage(tileEl, e.clientX - rect.left, e.clientY - rect.top);
    }
    onDragStart?.(payload);
  }

  function endDrag() {
    if (reorderDrag) onReorderEnd?.();
    else onDragEnd?.();
    reorderDrag = false;
  }

  function openRename() {
    freezeSize();
    renaming = true;
  }

  function closeRename() {
    renaming = false;
    editSize = null;
  }

  function commitRename(value: string) {
    const clean = value.trim();
    if (clean) onRename?.(clean);
    closeRename();
  }

  function openCategory() {
    freezeSize();
    editingCategory = true;
  }

  function closeCategory() {
    editingCategory = false;
    editSize = null;
  }

  function commitCategory(value: string) {
    onSetCategory?.(value.trim());
    closeCategory();
  }
</script>

<!-- The plugin's picture beside the knob grid: as tall as the grid (stretched
     to it, so a pixel of rounding never shows), as wide as its own shape at that
     height. A plain lazy image of the copy the drawer picked, so a library of
     hundreds of patches decodes only small copies of what comes near view. -->
{#snippet pluginPictureBox(pic: { src: string; width: number; height: number })}
  <span
    class="relative mr-1 flex-none self-stretch overflow-hidden rounded-md bg-ink/5"
    style:width="{pic.width}px"
    style:min-height="{pic.height}px"
  >
    <img
      src={pic.src}
      alt=""
      loading="lazy"
      decoding="async"
      draggable="false"
      onerror={() => (pictureFailed = true)}
      class="pointer-events-none absolute inset-0 h-full w-full object-cover"
    />
  </span>
{/snippet}

<div
  class={[
    'patch-tile group relative flex w-fit flex-none cursor-grab flex-col overflow-hidden rounded-xl border border-ink/20 bg-panel select-none',
    // The usual cap, unless a photo or a plugin picture sets its own (the
    // style below).
    !artwork && !picture && 'max-w-56',
    shown.color && 'tile-tinted',
    shown.styleVariant === 'bold' && 'variant-bold',
    shown.styleVariant === 'outline' && 'variant-outline',
    pluginId === undefined && 'cursor-default opacity-45 grayscale-[.5]',
    revealed && 'animate-reveal-pulse',
  ]}
  style={shown.color ? `--module-color:${shown.color}` : undefined}
  style:max-width={artwork
    ? `${artworkBox.cap + 2}px`
    : picture
      ? `calc(14rem + ${picture.width + 12}px)`
      : undefined}
  style:width={editSize ? `${editSize.width}px` : undefined}
  style:height={editSize ? `${editSize.height}px` : undefined}
  data-reveal-id={patch.id}
  bind:this={tileEl}
  {draggable}
  ondragstart={startDrag}
  ondragend={endDrag}
  role="listitem"
  {@attach tooltip(
    pluginId === undefined
      ? `${patch.pluginName} is not installed`
      : onReorderStart
        ? 'Drag to the rack · reorder within the drawer'
        : undefined,
  )}
>
  <div class="tile-header relative flex items-center gap-1 py-1 pr-2 pl-1">
    <!-- The same grip the drawer's other draggable things carry (see
         BrowseTone3000Tile, the plugin chips): one mark meaning "take hold of
         this", dropped only when the tile cannot be dragged at all — a patch
         whose plugin is not installed is an ordinary, dimmed label. -->
    {#if pluginId !== undefined}
      <DotsSixVerticalIcon
        size={14}
        weight="bold"
        class="flex-none text-muted opacity-60 transition-opacity group-hover:opacity-100"
        aria-hidden="true"
      />
    {:else}
      <span class="w-1 flex-none" aria-hidden="true"></span>
    {/if}
    {#if renaming}
      <InlineRenameInput
        value={patch.name}
        ariaLabel="Rename patch"
        class="text-input min-w-0 flex-1 px-1 py-0 text-[length:var(--drawer-font-title,.8rem)]"
        onCommit={commitRename}
        onCancel={closeRename}
      />
    {:else}
      {#if shown.icon}
        <span class="tile-glyph shrink-0" aria-hidden="true">
          <ModuleGlyph icon={shown.icon} size={16} />
        </span>
      {/if}
      <span
        class="min-w-0 flex-1 truncate text-[length:var(--drawer-font-title,.8rem)] font-semibold tracking-[.2px] text-ink"
        >{title}</span
      >
      {#if patch.readOnly}
        <!-- Same floating hover reveal as the edit cluster below: the badge
             answers "why can't I edit this?", a question only asked once the
             pointer is on the tile — holding width for it all the time is
             what it costs, not what it earns. Like that cluster, it blurs
             what is behind it only while it is shown (see there). -->
        {#if onShowPackage}
          <!-- The badge is also the way back to what installed this. It
               already says "a package put me here"; the only question it
               raises is which one, and the Packages panel is the one place
               that answers. -->
          <button
            type="button"
            class="absolute inset-y-0.5 right-1 flex cursor-pointer items-center rounded bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] px-1 text-[length:var(--drawer-font-label,.7rem)] text-muted opacity-0 transition-[opacity,backdrop-filter] group-focus-within:opacity-100 group-focus-within:backdrop-blur-[2px] group-hover:opacity-100 group-hover:backdrop-blur-[2px] hover:text-accent focus-visible:opacity-100 focus-visible:backdrop-blur-[2px]"
            onclick={(e) => {
              // The tile is a drag source and, in the plugin list, a click
              // target of its own; neither should fire because the badge was
              // pressed.
              e.stopPropagation();
              onShowPackage?.();
            }}
            ondragstart={(e) => e.preventDefault()}
            aria-label="Show the package {patch.name} was installed with"
            {@attach tooltip('Installed with a package — show it')}>Pack</button
          >
        {:else}
          <span
            class="absolute inset-y-0.5 right-1 flex items-center rounded bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] px-1 text-[length:var(--drawer-font-label,.7rem)] text-muted opacity-0 transition-[opacity,backdrop-filter] group-hover:opacity-100 group-hover:backdrop-blur-[2px]"
            {@attach tooltip('Installed with a package')}>Pack</span
          >
        {/if}
      {:else}
        <!-- Floating over the title's right end rather than beside it, so the
             tile stays exactly as wide as its content — invisible buttons in
             the flow would hold that width open all the time. The backing
             keeps them legible over the letters they overlap. -->
        <!-- The row is the full height of the header, and each button owns its
             share of it: these are the tile's only click targets other than the
             drag, and a 13 px glyph in half a pixel of padding was a dot to aim
             at. Sized so the three still float clear of the title's last
             letters at the drawer's smallest zoom.

             The blur behind the backing is on only while the row is shown,
             and fades out with it. A backdrop filter gives an element a
             compositor layer of its own even at opacity 0, so one per tile
             made every repaint anywhere in the window re-layer the whole
             library: with 500 patches the app ran at 15 frames a second
             while the tuner's needle moved. -->
        <span
          class={[
            'absolute inset-y-0 right-1 flex items-center gap-0.5 rounded bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] px-1 opacity-0 transition-[opacity,backdrop-filter] group-focus-within:opacity-100 group-focus-within:backdrop-blur-[2px] group-hover:opacity-100 group-hover:backdrop-blur-[2px]',
            lookOpen && 'opacity-100 backdrop-blur-[2px]',
          ]}
        >
          <button
            type="button"
            class="cursor-pointer rounded p-1 text-muted hover:bg-ink/10 hover:text-accent"
            onclick={openRename}
            aria-label="Rename patch {patch.name}"
            {@attach tooltip('Rename patch')}
          >
            <PencilSimpleIcon size={15} />
          </button>
          <button
            type="button"
            class="cursor-pointer rounded p-1 text-muted hover:bg-ink/10 hover:text-accent"
            onclick={openCategory}
            aria-label="Set category for patch {patch.name}"
            {@attach tooltip('Set category')}
          >
            <TagIcon size={15} />
          </button>
          {#if onSetLook}
            <!-- The look, edited in place like the name and the category: a
                 read-modify-write of the patch's own file that leaves the tone
                 and the mapping alone — never the card's Update, which
                 recaptures both. It opens above the tile, since the drawer can
                 be shorter than the pickers are tall. -->
            <Popover bind:open={lookOpen} maxHeight={480} gap={6} preferUp ariaHasPopup="dialog">
              {#snippet trigger(props)}
                <button
                  {...props}
                  class={[
                    'cursor-pointer rounded p-1 text-muted hover:bg-ink/10 hover:text-accent',
                    lookOpen && 'bg-ink/10 text-accent',
                  ]}
                  aria-label="Change the look of patch {patch.name}"
                  {@attach tooltip('Look')}
                >
                  <PaletteIcon size={15} />
                </button>
              {/snippet}
              <div class="look-panel">
                <div class="look-heading">
                  <span class="look-title">Look</span>
                  <span class="look-hint">Applied when the patch is next loaded</span>
                </div>
                <LookPicker
                  look={patch}
                  onPick={onSetLook}
                  onPreview={(preview) => (lookPreview = preview)}
                  withPicture
                  subject="Patch"
                />
              </div>
            </Popover>
          {/if}
          <button
            type="button"
            class="cursor-pointer rounded p-1 text-muted hover:bg-danger/15 hover:text-danger"
            onclick={onDelete}
            aria-label="Delete patch {patch.name}"
            {@attach tooltip('Delete patch')}
          >
            <TrashIcon size={15} />
          </button>
        </span>
      {/if}
    {/if}
  </div>

  {#if artwork && !editingCategory}
    <!-- The tone's photo, edge to edge under the title as a plugin tile's
         picture is under its name, and the same height as one. No
         crossOrigin, same reasoning as Tone3000Badge: a plain image load
         succeeds where a CORS request would fail on any CDN response that
         happens to lack the header. -->
    <img
      src={artwork}
      alt=""
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      draggable="false"
      onerror={() => (artworkFailed = true)}
      class="block w-full flex-none border-b border-ink/10 object-cover"
      style:min-width="{artworkBox.width}px"
      style:height="{artworkBox.height}px"
    />
  {/if}

  <!-- At small the drawer lists names only (its View menu says so): no knob
       preview and no picture, only a TONE3000 tone's credit, which their terms
       ask to be on the tile. A plain patch is then its header alone. -->
  {#if !compact || editingCategory || patch.tone3000}
    <div
      class={['flex flex-1 flex-col px-2', compact || artwork ? 'py-1.5' : 'min-h-9 pt-1.5 pb-2']}
    >
      {#if editingCategory}
        <InlineRenameInput
          value={patch.category ?? ''}
          ariaLabel="Category for patch {patch.name} (empty for automatic)"
          class="text-input min-w-0 px-1 py-0 text-[length:var(--drawer-font-label,.7rem)]"
          onCommit={commitCategory}
          onCancel={closeCategory}
        />
      {:else if compact}
        <!-- Names only. -->
      {:else if artwork}
        <!-- Drawn above, edge to edge. -->
      {:else if layout.shown.length > 0}
        <div class="flex items-start gap-1">
          {#if picture}
            {@render pluginPictureBox(picture)}
          {/if}
          <div
            class="grid gap-x-1.5 gap-y-1"
            style:grid-template-columns="repeat({layout.cols}, 2.75rem)"
            style:grid-template-rows="repeat({ROWS}, auto)"
          >
            {#each layout.shown as knob (knob.pos)}
              {@const cell = cellOf(knob.pos ?? 0)}
              <span
                class="flex w-11 flex-col items-center gap-0.5"
                style:grid-column={cell.col + 1}
                style:grid-row={cell.row + 1}
              >
                <span class="mini-knob" aria-hidden="true"></span>
                <span
                  class="w-full truncate text-center text-[length:var(--drawer-font-micro,.6rem)] tracking-[.02em] text-muted uppercase"
                  >{knob.label}</span
                >
              </span>
            {/each}
          </div>
          {#if layout.hidden > 0}
            <span
              class="mt-1.5 rounded bg-ink/10 px-1 py-px text-[length:var(--drawer-font-label,.7rem)] text-muted"
              {@attach tooltip(`${layout.hidden} more ${layout.hidden === 1 ? 'knob' : 'knobs'}`)}
              >+{layout.hidden}</span
            >
          {/if}
        </div>
      {:else if picture}
        <div class="flex items-center gap-2">
          {@render pluginPictureBox(picture)}
          <span class="min-w-0 truncate text-[length:var(--drawer-font-label,.7rem)] text-muted"
            >{patch.pluginName}</span
          >
        </div>
      {:else}
        <span class="truncate text-[length:var(--drawer-font-label,.7rem)] text-muted"
          >{patch.pluginName}</span
        >
      {/if}

      {#if patch.tone3000}
        <!-- Where this tone came from, and who made it. Attribution is an
           obligation under TONE3000's terms, not decoration — so it rides on
           the tile itself rather than living only in a tooltip. -->
        <div class={[!compact && !artwork && 'mt-1.5']}>
          <Tone3000Badge
            provenance={patch.tone3000}
            size="compact"
            missing={captureMissing}
            {onRepair}
            onOpen={onOpenTone}
          />
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* The header band, tint, style variants and icon follow ModuleCard's rules
     (its .module-header / .module-tinted / .variant-*) so the tile reads as a
     small version of the card it will produce — same indirection through
     --module-tint, same lightness clamps in both themes. Kept local rather
     than shared: the card's rules carry glow tokens, hover states and bypass
     variants a static tile has no use for. A patch's *texture* is deliberately
     not mirrored — at tile scale the patterns alias into noise; it is still set
     from the Look popover and shows once the patch is loaded. Its picture
     choice is mirrored, by the plugin picture beside the knob grid. */
  /* The transform is for the drag ghost: Chromium snapshots a dragged element
     without isolating it from its parent, so the pixels behind the rounded
     corners — the drawer's chrome — ride into the ghost as opaque squares. A
     no-op transform forces the tile into its own paint layer and the ghost
     keeps its transparency (react-dnd#788; same rule on the drawer's plugin
     chips and BrowseTone3000Tile). */
  .patch-tile {
    transform: translate(0, 0);
  }
  .tile-header {
    background: color-mix(in srgb, var(--color-ink) 4%, transparent);
    border-bottom: 1px solid color-mix(in srgb, var(--color-ink) 10%, transparent);
  }
  .tile-tinted {
    --module-tint: oklch(from var(--module-color) max(l, 0.55) c h);
    /* Re-point the accent so the knob indicators adopt the patch colour,
       exactly as they will on the module the drop creates. */
    --color-accent: var(--module-tint);
    border-color: color-mix(in srgb, var(--module-tint) 55%, transparent);
    background: color-mix(in srgb, var(--module-tint) 9%, var(--color-panel));
  }
  .tile-tinted .tile-header {
    background: color-mix(in srgb, var(--module-tint) 16%, transparent);
    border-bottom-color: color-mix(in srgb, var(--module-tint) 32%, transparent);
  }
  .tile-tinted.variant-bold {
    background: color-mix(in srgb, var(--module-tint) 26%, var(--color-panel));
    border-color: color-mix(in srgb, var(--module-tint) 85%, transparent);
  }
  .tile-tinted.variant-bold .tile-header {
    background: color-mix(in srgb, var(--module-tint) 42%, transparent);
    border-bottom-color: color-mix(in srgb, var(--module-tint) 55%, transparent);
  }
  .tile-tinted.variant-outline {
    background: var(--color-panel);
    border-color: color-mix(in srgb, var(--module-tint) 90%, transparent);
  }
  .tile-tinted.variant-outline .tile-header {
    background: color-mix(in srgb, var(--module-tint) 10%, transparent);
    border-bottom-color: color-mix(in srgb, var(--module-tint) 60%, transparent);
  }
  :global(:root[data-theme='light']) .tile-tinted {
    --module-tint: oklch(from var(--module-color) 0.52 c h);
  }
  /* Light: an uncoloured tile sits white-on-white against the drawer's
     near-white chrome, leaving its border doing all the work — so it takes a
     panel a step below the chrome instead (same value as the plugin chips'
     and BrowseTone3000Tile's light blocks). Only the unstyled ones: a tile
     the user has coloured mixes its tint over the normal white panel. */
  :global(:root[data-theme='light']) .patch-tile:not(.tile-tinted) {
    --color-panel: rgb(238 242 247 / 0.94);
    --color-panel-solid: #eef2f7;
  }
  @supports not (color: oklch(from white l c h)) {
    .tile-tinted,
    :global(:root[data-theme='light']) .tile-tinted {
      --module-tint: var(--module-color);
    }
  }

  /* The Look popover's panel: the card's options panel at the same width, so
     the shared pickers lay out the same in both. */
  .look-panel {
    display: flex;
    width: 236px;
    min-height: 0;
    flex-direction: column;
    gap: 10px;
    overflow-y: auto;
    padding: 10px;
  }
  .look-heading {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 2px;
  }
  .look-title {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.2px;
    color: var(--color-ink);
  }
  .look-hint {
    font-size: 10px;
    color: var(--color-muted);
  }

  /* Same accent-in-scope colouring as the card's header glyph. */
  .tile-glyph {
    display: inline-flex;
    color: var(--color-accent);
  }

  /* A 22px echo of the Knob face (see Knob.svelte), indicator pinned at
     12 o'clock — the neutral "no value known" position. */
  .mini-knob {
    position: relative;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--color-knob);
    border: 1px solid color-mix(in srgb, var(--color-ink) 20%, transparent);
    box-shadow: inset 0 2px 5px color-mix(in srgb, var(--color-void) 70%, transparent);
  }
  /* Light inverts the dished face into a raised cap, same reasoning and same
     shape as the full Knob's light override — scaled to 22px. */
  :global(:root[data-theme='light']) .mini-knob {
    box-shadow:
      inset 0 1px 0 var(--color-lit),
      inset 0 -2px 4px color-mix(in srgb, var(--color-void) 30%, transparent),
      0 1px 2px color-mix(in srgb, var(--color-void) 28%, transparent);
  }
  .mini-knob::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 50%;
    width: 2px;
    height: 6px;
    border-radius: 1px;
    background: var(--color-accent);
    transform: translateX(-50%);
  }
</style>
