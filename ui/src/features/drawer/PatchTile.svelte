<script lang="ts">
  import {
    DotsSixVerticalIcon,
    PaletteIcon,
    PencilSimpleIcon,
    PlugIcon,
    StarIcon,
    TrashIcon,
  } from 'phosphor-svelte';
  import type { Snippet } from 'svelte';
  import type { DrawerPluginSize, Patch, RackPictures } from '../../lib/engine/types';
  import { showsCardPicture } from '../module/cardPicture';
  import {
    DRAWER_PICTURE_HEIGHTS,
    PATCH_TILE_MIN_WIDTH_CAP,
    TONE_PHOTO_ASPECT,
  } from './drawerPicture';
  import { applyLookChange, type LookChange } from '../../lib/engine/moduleAppearance';
  import Popover from '../../lib/components/Popover.svelte';
  import LookPicker from '../module/LookPicker.svelte';
  import ModuleGlyph from '../../lib/components/icons/ModuleGlyph.svelte';
  import { patchTitleOverride } from '../../lib/engine/patches';
  import InlineRenameInput from '../../lib/components/InlineRenameInput.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import Tone3000Badge from '../tone3000/Tone3000Badge.svelte';

  /**
   * One patch in the module drawer, built like the drawer's plugin tiles: its
   * title over a picture, edge to edge and as tall as a plugin tile's at the
   * drawer's size, with one line below. Purely presentational — the full
   * ModuleCard is interactive down to every knob, and none of that belongs in
   * a picker tile. The header still wears the patch's colour, style and icon,
   * as the card the drop creates will.
   *
   * The picture says which plugin the patch is for (issue #90): the plugin's
   * own picture, under the card's rule for whether it shows (the patch's
   * Picture choice, overridden by Settings → Rack pictures), with the
   * plugin's name on the line below. A TONE3000 patch shows its **tone's
   * photograph** instead — every one of them is the same plugin, while the
   * picture of the amp is the whole reason someone reaches for one over
   * another — and its credit on that line, which TONE3000's terms ask for.
   * No picture, or one that will not load, leaves the same quiet placeholder
   * a plugin tile without one has. At small the drawer lists names only.
   *
   * The line below the picture names the plugin until the patch has tags,
   * which then take its place (a TONE3000 tone keeps its credit there). A
   * click on the tile opens its tag menu, as does the tag button in the title
   * bar's corner; the star beside it (on hover, and lit while on) is
   * Favourites.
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
    /** The drawer's size (`AppSettings.drawerPluginSize`, its size switch).
        Small is names only: no picture or photo, just the header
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
    /** The patch's tags (drawerTags.ts), shown on the line below the picture. */
    tags?: readonly string[];
    /** Starred: in Favourites. */
    favorite?: boolean;
    onToggleFavorite?: () => void;
    /** The tile's tag menu (DrawerTagMenu), rendered by the drawer with the
        trigger classes given. A click anywhere on the tile that is not one of
        its own buttons presses that trigger. */
    tagMenu?: Snippet<[string]>;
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
    tags = [],
    favorite = false,
    onToggleFavorite,
    tagMenu,
    onSetLook,
    onDelete,
    captureMissing = false,
    onRepair,
    onOpenTone,
    onShowPackage,
  }: Props = $props();

  let renaming = $state(false);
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
      the rename input carries an input's ~20-character intrinsic width — so
      without the freeze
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

  /** What fills the picture box under the title, none at small: the tone's
      photo, else the plugin's picture, else a placeholder. As tall as every
      other picture in the drawer at this size (a plugin tile's), and at
      least as wide as the picture's shape at that height (the placeholder's
      3:2, a plugin tile's). The tile may grow past that to
      `PATCH_TILE_MIN_WIDTH_CAP` so the line below stays whole, the picture then
      covering the wider box; the title is cut short rather than widening it
      further. */
  const media = $derived.by(() => {
    const height = DRAWER_PICTURE_HEIGHTS[size];
    if (height === undefined) return undefined;
    const width = artwork
      ? Math.round(height * TONE_PHOTO_ASPECT)
      : picture
        ? picture.width
        : Math.round(height * 1.5);
    return { height, width, cap: Math.max(width, PATCH_TILE_MIN_WIDTH_CAP) };
  });

  /** Draggable only with an installed plugin: dropping it could otherwise
      create nothing. */
  const draggable = $derived(pluginId !== undefined && !renaming);

  /** The tile element, so the whole tile is always what follows the cursor —
      see startDrag. */
  let tileEl = $state<HTMLElement>();
  // patchTitleOverride, not a bare displayName read: a TONE3000 patch's stored
  // displayName is whatever the sealed card was called when it was saved — the
  // tone's title, as often as not — while its own name is the one the user gave
  // it. The tile must show the same title loading the patch would put on the card.
  const title = $derived(patchTitleOverride(patch) ?? patch.name);

  function startDrag(e: DragEvent) {
    if (!draggable || pluginId === undefined || !e.dataTransfer) return;
    e.dataTransfer.effectAllowed = 'copy';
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

  /** A click on the tile itself opens its tag menu, by pressing the menu's
      own button so the menu hangs off the same place either way; the tile's
      buttons, the rename field and the T3K mark keep their clicks. */
  function clickTile(e: MouseEvent) {
    if (renaming || (e.target as Element | null)?.closest('button, input, a')) return;
    tileEl?.querySelector<HTMLElement>('[data-tag-menu]')?.click();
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
</script>

<!-- The click opens the tile's tag menu; the Tags button in its title bar is
     the keyboard's way to the same place. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div
  class={[
    'patch-tile group relative flex w-fit flex-none cursor-grab flex-col overflow-hidden rounded-xl border border-ink/20 bg-panel select-none',
    // The usual cap, unless the picture box sets its own (the style below).
    !media && 'max-w-56',
    shown.color && 'tile-tinted',
    shown.styleVariant === 'bold' && 'variant-bold',
    shown.styleVariant === 'outline' && 'variant-outline',
    pluginId === undefined && 'cursor-default opacity-45 grayscale-[.5]',
    revealed && 'animate-reveal-pulse',
  ]}
  style={shown.color ? `--module-color:${shown.color}` : undefined}
  style:max-width={media ? `${media.cap + 2}px` : undefined}
  style:width={editSize ? `${editSize.width}px` : undefined}
  style:height={editSize ? `${editSize.height}px` : undefined}
  data-reveal-id={patch.id}
  bind:this={tileEl}
  {draggable}
  ondragstart={startDrag}
  ondragend={() => onDragEnd?.()}
  onclick={clickTile}
  role="listitem"
  {@attach tooltip(
    pluginId === undefined
      ? `${patch.pluginName} is not installed`
      : 'Drag to the rack · click to tag',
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
      <!-- The tag button and the star sit in the title bar's corner on every
           tile, a pack's included: shown on hover or focus, the star lit while
           the patch is a favourite. In the flow, so the floating controls
           below start left of them and never cover them. -->
      {@render tagMenu?.(
        'relative z-10 flex flex-none cursor-pointer items-center rounded p-0.5 text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-ink/10 hover:text-accent focus-visible:opacity-100 aria-expanded:opacity-100',
      )}
      {#if onToggleFavorite}
        <button
          type="button"
          class={[
            'relative z-10 flex flex-none cursor-pointer items-center rounded p-0.5 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-ink/10 focus-visible:opacity-100',
            favorite ? 'text-hot' : 'text-muted opacity-0 hover:text-hot',
          ]}
          onclick={onToggleFavorite}
          aria-pressed={favorite}
          aria-label={favorite ? `Unstar patch ${patch.name}` : `Star patch ${patch.name}`}
          {@attach tooltip(favorite ? 'Remove from Favourites' : 'Add to Favourites')}
        >
          <StarIcon size={14} weight={favorite ? 'fill' : 'regular'} />
        </button>
      {:else if favorite}
        <StarIcon size={12} weight="fill" class="flex-none text-hot" aria-label="Favourite" />
      {/if}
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
            class="absolute inset-y-0.5 right-12 flex cursor-pointer items-center rounded bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] px-1 text-[length:var(--drawer-font-label,.7rem)] text-muted opacity-0 transition-[opacity,backdrop-filter] group-focus-within:opacity-100 group-focus-within:backdrop-blur-[2px] group-hover:opacity-100 group-hover:backdrop-blur-[2px] hover:text-accent focus-visible:opacity-100 focus-visible:backdrop-blur-[2px]"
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
            class="absolute inset-y-0.5 right-12 flex items-center rounded bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] px-1 text-[length:var(--drawer-font-label,.7rem)] text-muted opacity-0 transition-[opacity,backdrop-filter] group-hover:opacity-100 group-hover:backdrop-blur-[2px]"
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
            'absolute inset-y-0 right-12 flex items-center gap-0.5 rounded bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] px-1 opacity-0 transition-[opacity,backdrop-filter] group-focus-within:opacity-100 group-focus-within:backdrop-blur-[2px] group-hover:opacity-100 group-hover:backdrop-blur-[2px]',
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
          {#if onSetLook}
            <!-- The look, edited in place like the name: a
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

  {#if media}
    <!-- The picture box, edge to edge under the title as a plugin tile's is
         under its name. Plain lazy images: the plugin picture is the copy the
         drawer picked for this box, so a library of hundreds of patches
         decodes only small copies of what comes near view. The tone's photo
         takes no crossOrigin, same reasoning as Tone3000Badge: a plain image
         load succeeds where a CORS request would fail on any CDN response
         that happens to lack the header. -->
    <span
      class="flex w-full flex-none items-center justify-center overflow-hidden border-b border-ink/10 bg-ink/5"
      style:min-width="{media.width}px"
      style:height="{media.height}px"
    >
      {#if artwork}
        <img
          src={artwork}
          alt=""
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          draggable="false"
          onerror={() => (artworkFailed = true)}
          class="pointer-events-none h-full w-full object-cover"
        />
      {:else if picture}
        <img
          src={picture.src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable="false"
          onerror={() => (pictureFailed = true)}
          class="pointer-events-none h-full w-full object-cover"
        />
      {:else}
        <PlugIcon
          size={Math.round(media.height * 0.28)}
          class="text-muted opacity-35"
          aria-hidden="true"
        />
      {/if}
    </span>
  {/if}

  <!-- The line below the picture: a TONE3000 tone's credit — attribution is
       an obligation under their terms, not decoration, so it rides on the
       tile itself rather than living only in a tooltip, at small too — else
       the patch's tags, else which plugin the patch is for. At small a plain
       patch is its header alone (names only, as the size switch says). -->
  {#if !compact || patch.tone3000}
    <div class="flex min-w-0 px-2 py-1.5">
      {#if patch.tone3000}
        <Tone3000Badge
          provenance={patch.tone3000}
          size="compact"
          missing={captureMissing}
          {onRepair}
          onOpen={onOpenTone}
        />
      {:else if tags.length > 0}
        <span class="min-w-0 truncate text-[length:var(--drawer-font-label,.7rem)] text-ink/75"
          >{tags.join(' · ')}</span
        >
      {:else}
        <span class="min-w-0 truncate text-[length:var(--drawer-font-label,.7rem)] text-muted"
          >{patch.pluginName}</span
        >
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
     choice is mirrored, by the plugin picture under the title. */
  /* The transform is for the drag ghost: Chromium snapshots a dragged element
     without isolating it from its parent, so the pixels behind the rounded
     corners — the drawer's chrome — ride into the ghost as opaque squares. A
     no-op transform forces the tile into its own paint layer and the ghost
     keeps its transparency (react-dnd#788; same rule on the drawer's plugin
     chips and BrowseTone3000Tile). */
  .patch-tile {
    transform: translate(0, 0);
  }
  /* Its tag menu is open: the accent ring, outside the border so the tint
     and style variants keep theirs, saying which card the menu is for. The
     drawer's accent, not this tile's: a tinted tile re-points --color-accent
     at its own colour. */
  .patch-tile:has(:global([data-tag-menu][aria-expanded='true'])) {
    box-shadow:
      0 0 0 2px var(--drawer-accent, var(--color-accent)),
      0 0 0 4px color-mix(in srgb, var(--drawer-accent, var(--color-accent)) 25%, transparent);
  }
  .tile-header {
    background: color-mix(in srgb, var(--color-ink) 4%, transparent);
    border-bottom: 1px solid color-mix(in srgb, var(--color-ink) 10%, transparent);
  }
  .tile-tinted {
    --module-tint: oklch(from var(--module-color) max(l, 0.55) c h);
    /* Re-point the accent so the header's icon adopts the patch colour,
       exactly as it will on the module the drop creates. */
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
</style>
