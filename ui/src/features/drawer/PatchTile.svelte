<script lang="ts">
  import {
    DotsSixVerticalIcon,
    PackageIcon,
    PaletteIcon,
    PencilSimpleIcon,
    PlugIcon,
    TagIcon,
    TrashIcon,
  } from 'phosphor-svelte';
  import type { Snippet } from 'svelte';
  import type { DrawerPluginSize, Patch, RackPictures } from '../../lib/engine/types';
  import { showsCardPicture } from '../module/cardPicture';
  import { patchCoverBox } from './drawerPicture';
  import { applyLookChange, type LookChange } from '../../lib/engine/moduleAppearance';
  import Popover from '../../lib/components/Popover.svelte';
  import LookPicker from '../module/LookPicker.svelte';
  import ModuleGlyph from '../../lib/components/icons/ModuleGlyph.svelte';
  import { patchTitleOverride } from '../../lib/engine/patches';
  import InlineRenameInput from '../../lib/components/InlineRenameInput.svelte';
  import RowButton from '../../lib/components/RowButton.svelte';
  import TileCorner from './TileCorner.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import Tone3000Badge from '../tone3000/Tone3000Badge.svelte';

  /**
   * One patch in the module drawer, drawn like a module card with its cover
   * showing: the picture fills the tile edge to edge, and the title and one
   * line below it sit on the same black scrim the rack lays over a card's
   * cover. No header or footer bar; every tile at a size is the same size
   * (`patchCoverBox`), so a row of them lines up whatever pictures they show.
   * Purely presentational — the full ModuleCard is interactive down to every
   * knob, and none of that belongs in a picker tile. The patch's colour is
   * its edge and its icon's colour, as on a tinted card; its style variant
   * makes that edge stronger or plainer.
   *
   * The picture says which plugin the patch is for (issue #90): the plugin's
   * own picture, under the card's rule for whether it shows (the patch's
   * Picture choice, overridden by Settings → Rack pictures), with the
   * plugin's name on the line below. A TONE3000 patch shows its **tone's
   * photograph** instead — every one of them is the same plugin, while the
   * picture of the amp is the whole reason someone reaches for one over
   * another — and its credit on that line, which TONE3000's terms ask for.
   * No picture, or one that will not load, leaves a quiet placeholder above
   * the caption, which then sits on the tile's own panel. At small the drawer
   * lists names only: the tile is its title (and a tone's credit), on a panel.
   *
   * The line below the title names the plugin until the patch has tags,
   * which then take its place (a TONE3000 tone keeps its credit there). A
   * click on the tile opens its tag menu. Two buttons sit in its top-right
   * corner on hover: a ⋯ menu (Rename, Look…, Tags…, Delete; a pack patch's
   * Tags… and Show package) and the star, which stays lit while the patch is
   * a favourite. A right-click opens the same menu.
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
    /** Whether a click on the tile opens its tag menu: only while the drawer
        shows its tag filters (`AppSettings.drawerTagRow`), so someone who
        never tags is not handed a tag prompt for clicking a picture. The ⋯
        menu's Tags… is there either way. */
    clickToTag?: boolean;
    /** The patch's plugin's picture, when it has one and the drawer's size
        shows one: the copy that covers this tile (the drawer picks it, see
        drawerPicture.ts). Keyed by name + format, so a dimmed tile has one
        too. */
    pluginPicture?: { src: string };
    /** The drawer's size (`AppSettings.drawerPluginSize`, its size switch),
        which sets the tile's box (`patchCoverBox`). Small is names only: no
        picture or photo, just the title (and a TONE3000 tone's credit). */
    size?: DrawerPluginSize;
    /** `AppSettings.rackPictures`, which decides with the patch's own choice
        whether the picture shows — the same rule as the card's. */
    rackPictures?: RackPictures;
    /** A drag left this tile; Rack owns the in-flight state, because the
        payload in dataTransfer is unreadable until the drop lands. */
    onDragStart?: (payload: { pluginId: string; patchId: string }) => void;
    onDragEnd?: () => void;
    onRename?: (name: string) => void;
    /** The patch's tags (drawerTags.ts), shown on the line below the title. */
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
    clickToTag = false,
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
  /** The Look popover is open. It is opened from the menu, by pressing an
      unseen anchor across the tile's top edge, so it hangs from the tile
      rather than from a menu row that closes as it opens. */
  let lookOpen = $state(false);
  let corner = $state<TileCorner>();
  let lookAnchorEl = $state<HTMLElement>();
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

  /** The tile's box at this size, or undefined at small (names only). */
  const cover = $derived(patchCoverBox(size));
  const compact = $derived(cover === undefined);

  /** The tile's size at small, frozen while the rename field is open. A
      names-only tile is sized by its content (`w-fit`), and the field carries
      an input's ~20-character intrinsic width — so without the freeze the
      tile jumps the moment editing starts and shoves its neighbours around.
      Measured in layout pixels (offsetWidth is blind to the chrome zoom),
      released when the field closes so a committed rename may size the tile
      honestly. A cover tile has a fixed box and needs none of this. */
  let editSize = $state<{ width: number; height: number } | null>(null);
  function freezeSize() {
    editSize =
      compact && tileEl ? { width: tileEl.offsetWidth, height: tileEl.offsetHeight } : null;
  }

  /** The artwork is a remote image on TONE3000's CDN, so it can simply not
      arrive — offline, or a tone taken down. One flag, and the tile goes back
      to being an ordinary patch tile. */
  let artworkFailed = $state(false);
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
    !compact && pluginPicture && !pictureFailed && showsCardPicture(shown.picture, rackPictures)
      ? pluginPicture
      : undefined,
  );
  /** A picture fills the tile: the caption sits on the black scrim, in light
      text whatever the theme, as a card's header does over its cover. */
  const onPicture = $derived(artwork !== undefined || picture !== undefined);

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
    // The picture is an <img>, which the browser treats as a drag source of
    // its own — grabbing the tile by the picture would otherwise drag the
    // picture alone. Naming the tile makes the ghost the whole tile wherever
    // it was taken hold of, and the offset keeps it under the cursor rather
    // than jumping to a corner.
    if (tileEl) {
      const rect = tileEl.getBoundingClientRect();
      e.dataTransfer.setDragImage(tileEl, e.clientX - rect.left, e.clientY - rect.top);
    }
    onDragStart?.(payload);
  }

  /** A click on the tile itself opens its tag menu (while `clickToTag`), by
      pressing the menu's own button so the menu hangs off the same place
      either way; the tile's buttons, the rename field and the T3K mark keep
      their clicks. */
  function clickTile(e: MouseEvent) {
    if (!clickToTag || renaming || (e.target as Element | null)?.closest('button, input, a'))
      return;
    tileEl?.querySelector<HTMLElement>('[data-tag-menu]')?.click();
  }

  /** The tag menu, opened from the ⋯ menu: the same press a click on the
      tile makes, so it hangs from the same place either way. */
  function openTags() {
    tileEl?.querySelector<HTMLElement>('[data-tag-menu]')?.click();
  }

  /** A right-click opens the ⋯ menu, by pressing its button so it hangs from
      the corner either way. The rename field keeps the browser's own menu. */
  function contextMenu(e: MouseEvent) {
    if (renaming || corner === undefined) return;
    e.preventDefault();
    corner.openMenu();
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

<!-- The click opens the tile's tag menu while the tag filters show; the ⋯
     menu's Tags… is the keyboard's way to the same place. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div
  class={[
    'patch-tile drawer-tile group relative flex flex-none cursor-grab flex-col overflow-hidden rounded-xl border bg-panel select-none',
    compact && 'w-fit max-w-56',
    onPicture && 'on-picture',
    shown.color && 'tile-tinted',
    shown.styleVariant === 'bold' && 'variant-bold',
    shown.styleVariant === 'outline' && 'variant-outline',
    pluginId === undefined && 'cursor-default opacity-45 grayscale-[.5]',
    revealed && 'animate-reveal-pulse',
  ]}
  style={shown.color ? `--module-color:${shown.color}` : undefined}
  style:width={editSize ? `${editSize.width}px` : cover ? `${cover.width}px` : undefined}
  style:height={editSize ? `${editSize.height}px` : cover ? `${cover.height}px` : undefined}
  data-reveal-id={patch.id}
  bind:this={tileEl}
  {draggable}
  ondragstart={startDrag}
  ondragend={() => onDragEnd?.()}
  onclick={clickTile}
  oncontextmenu={contextMenu}
  role="listitem"
  {@attach tooltip(
    pluginId === undefined
      ? `${patch.pluginName} is not installed`
      : clickToTag
        ? 'Drag to the rack · click to tag'
        : 'Drag to the rack',
  )}
>
  {#if cover}
    <!-- The cover: the picture behind the whole tile, the caption laid over
         its foot. Plain lazy images: the plugin picture is the copy the
         drawer picked for this box, so a library of hundreds of patches
         decodes only small copies of what comes near view. The tone's photo
         takes no crossOrigin, same reasoning as Tone3000Badge: a plain image
         load succeeds where a CORS request would fail on any CDN response
         that happens to lack the header. -->
    <span class="tile-cover" aria-hidden="true">
      {#if artwork}
        <img
          src={artwork}
          alt=""
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          draggable="false"
          onerror={() => (artworkFailed = true)}
        />
      {:else if picture}
        <img
          src={picture.src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable="false"
          onerror={() => (pictureFailed = true)}
        />
      {:else}
        <span class="tile-placeholder">
          {#if shown.icon}
            <ModuleGlyph icon={shown.icon} size={Math.round(cover.height * 0.2)} />
          {:else}
            <PlugIcon size={Math.round(cover.height * 0.2)} />
          {/if}
        </span>
      {/if}
    </span>
  {/if}

  <!-- The caption: title, then a TONE3000 tone's credit — attribution is an
       obligation under their terms, not decoration, so it rides on the tile
       itself rather than living only in a tooltip, at small too — else the
       patch's tags, else which plugin the patch is for. At small a plain
       patch is its title alone (names only, as the size switch says). -->
  <div
    class={[
      'tile-caption flex min-w-0 flex-col gap-0.5',
      compact ? 'py-1 pr-2 pl-1' : 'px-2.5 pb-2',
    ]}
  >
    <div class="flex min-w-0 items-center gap-1.5">
      <!-- At small the tile reads as the plugin chips beside it, so it keeps
           their grip; a cover tile is plainly a thing to pick up. Dropped
           when the tile cannot be dragged at all — a patch whose plugin is
           not installed is an ordinary, dimmed label. -->
      {#if compact}
        {#if pluginId !== undefined}
          <DotsSixVerticalIcon
            size={14}
            weight="bold"
            class="-mr-0.5 flex-none text-muted opacity-60 transition-opacity group-hover:opacity-100"
            aria-hidden="true"
          />
        {:else}
          <span class="w-1 flex-none" aria-hidden="true"></span>
        {/if}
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
            <ModuleGlyph icon={shown.icon} size={15} />
          </span>
        {/if}
        <span
          class="min-w-0 flex-1 truncate text-[length:var(--drawer-font-title,.8rem)] leading-tight font-semibold tracking-[.2px] text-ink"
          >{title}</span
        >
      {/if}
    </div>
    {#if !compact || patch.tone3000}
      <div class="flex min-w-0">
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

  <!-- The ⋯ menu and the star (TileCorner). Hidden while renaming, which
       needs the room. -->
  {#if !renaming}
    <!-- Unseen anchors the size of the tile for the panels the menu opens: the
         drawer's tag menu (a click on the tile presses it too) and the Look
         popover. Hidden with `visibility`, which keeps their box to hang a panel
         from (above or below the tile, as the room allows) and keeps them out of
         the tab order and the pointer's way; the menu is the keyboard's way to
         them. -->
    {@render tagMenu?.('tile-anchor')}
    {#if onSetLook && !patch.readOnly}
      <!-- The look, edited in place like the name: a read-modify-write of the
           patch's own file that leaves the tone and the mapping alone — never
           the card's Update, which recaptures both. It opens above the tile,
           since the drawer can be shorter than the pickers are tall. -->
      <Popover
        bind:open={lookOpen}
        maxHeight={480}
        gap={6}
        preferUp
        align="end"
        ariaHasPopup="dialog"
      >
        {#snippet trigger(props)}
          <button
            {...props}
            bind:this={lookAnchorEl}
            class="tile-anchor"
            tabindex="-1"
            aria-label="Change the look of patch {patch.name}"
          ></button>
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
    <TileCorner
      bind:this={corner}
      name="patch {patch.name}"
      {favorite}
      {onToggleFavorite}
      {compact}
      active={lookOpen}
    >
      {#snippet menu(close)}
        {#if patch.readOnly}
          <!-- Answers "why can't I rename this?" before it is asked. -->
          <p class="px-2 pt-1 pb-1.5 text-xs text-muted">Installed with a package</p>
        {:else}
          <RowButton role="menuitem" dense onclick={close(openRename)}>
            <PencilSimpleIcon size={14} aria-hidden="true" />
            <span class="flex-1 truncate">Rename</span>
          </RowButton>
          {#if onSetLook}
            <RowButton role="menuitem" dense onclick={close(() => lookAnchorEl?.click())}>
              <PaletteIcon size={14} aria-hidden="true" />
              <span class="flex-1 truncate">Look…</span>
            </RowButton>
          {/if}
        {/if}
        {#if tagMenu}
          <RowButton role="menuitem" dense onclick={close(openTags)}>
            <TagIcon size={15} weight={tags.length > 0 ? 'fill' : 'regular'} aria-hidden="true" />
            <span class="flex-1 truncate">Tags…</span>
          </RowButton>
        {/if}
        {#if patch.readOnly}
          {#if onShowPackage}
            <!-- The way back to what installed this: the Packages panel is
                 the one place that answers which package. -->
            <RowButton role="menuitem" dense onclick={close(() => onShowPackage?.())}>
              <PackageIcon size={14} aria-hidden="true" />
              <span class="flex-1 truncate">Show package</span>
            </RowButton>
          {/if}
        {:else if onDelete}
          <div class="mx-1 my-1 h-px bg-ink/10" role="none"></div>
          <RowButton role="menuitem" dense class="text-danger" onclick={close(() => onDelete?.())}>
            <TrashIcon size={14} aria-hidden="true" />
            <span class="flex-1 truncate">Delete</span>
          </RowButton>
        {/if}
      {/snippet}
    </TileCorner>
  {/if}
</div>

<style>
  /* The transform is for the drag ghost: Chromium snapshots a dragged element
     without isolating it from its parent, so the pixels behind the rounded
     corners — the drawer's chrome — ride into the ghost as opaque squares. A
     no-op transform forces the tile into its own paint layer and the ghost
     keeps its transparency (react-dnd#788; same rule on the drawer's plugin
     chips and BrowseTone3000Tile). */
  .patch-tile {
    transform: translate(0, 0);
    border-color: color-mix(in srgb, var(--color-ink) 14%, transparent);
    transition: border-color 0.15s ease;
  }
  .patch-tile:hover {
    border-color: color-mix(in srgb, var(--color-ink) 32%, transparent);
  }
  /* Its tag menu is open: the accent ring, outside the border so the tint
     and style variants keep theirs, saying which card the menu is for. The
     drawer's accent, not this tile's: a tinted tile re-points --color-accent
     at its own colour. */
  .patch-tile:has(:global([aria-expanded='true'])) {
    box-shadow:
      0 0 0 2px var(--drawer-accent, var(--color-accent)),
      0 0 0 4px color-mix(in srgb, var(--drawer-accent, var(--color-accent)) 25%, transparent);
  }

  /* --- The cover ----------------------------------------------------------
     The picture fills the tile behind the caption, positioned like the module
     card's cover: amps and pedals are photographed with the subject above
     centre. */
  .tile-cover {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .tile-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 40%;
  }
  /* No picture: a quiet mark in the space above the caption. */
  .tile-placeholder {
    display: flex;
    height: calc(100% - 2.75rem);
    align-items: center;
    justify-content: center;
    color: color-mix(in srgb, var(--color-ink) 24%, transparent);
  }
  .tile-tinted .tile-placeholder {
    color: color-mix(in srgb, var(--module-tint) 55%, transparent);
  }
  .patch-tile:not(.on-picture) .tile-caption {
    margin-top: auto;
  }
  /* Over a picture the caption sits on the module cover's scrim: black, not
     the panel colour (a panel-tinted scrim shows as a lighter band across a
     dark photograph, while black vanishes into it and still darkens a white
     one), with light text in both themes. The ink tokens are re-pointed
     rather than each element restyled, so the TONE3000 badge and the rename
     field inside follow without knowing they are on a picture. */
  .on-picture .tile-caption {
    position: relative;
    margin-top: auto;
    padding-top: 1.5rem;
    background: linear-gradient(to top, rgb(0 0 0 / 0.86), rgb(0 0 0 / 0.55) 60%, transparent);
    --color-ink: #ffffff;
    --color-muted: rgb(255 255 255 / 0.72);
    --color-field: rgb(0 0 0 / 0.6);
    /* The missing-capture chip: the dark theme's red, which is the one that
       reads on black. */
    --color-warn: oklch(70.4% 0.191 22.216);
  }

  /* The panels' anchors: the tile's own box, unseen. :global for the tag
     menu's trigger, which the drawer renders with the class handed it, and
     unlayered so it wins over that trigger's own utility classes. */
  .patch-tile :global(.tile-anchor) {
    position: absolute;
    inset: 0;
    width: auto;
    height: auto;
    padding: 0;
    visibility: hidden;
  }

  /* --- Colour ------------------------------------------------------------
     The patch's colour is the tile's edge and its icon's colour, as on a
     tinted module card, through the same --module-tint indirection and the
     same lightness clamps in both themes. A cover tile shows no fill: the
     picture is the tile. A tile without one — at small, or with no picture —
     takes the tinted card's fill, so the colour still reads. A patch's
     *texture* is deliberately not mirrored: at tile scale the patterns alias
     into noise; it shows once the patch is loaded. */
  .tile-tinted {
    --module-tint: oklch(from var(--module-color) max(l, 0.55) c h);
    /* Re-point the accent so the icon adopts the patch colour, exactly as it
       will on the module the drop creates. */
    --color-accent: var(--module-tint);
    border-color: color-mix(in srgb, var(--module-tint) 60%, transparent);
  }
  .tile-tinted:not(.on-picture) {
    background: color-mix(in srgb, var(--module-tint) 12%, var(--color-panel));
  }
  .tile-tinted:hover {
    border-color: color-mix(in srgb, var(--module-tint) 85%, transparent);
  }
  .tile-tinted.variant-bold {
    border-color: var(--module-tint);
    box-shadow: inset 0 0 0 1px var(--module-tint);
  }
  .tile-tinted.variant-bold:not(.on-picture) {
    background: color-mix(in srgb, var(--module-tint) 26%, var(--color-panel));
  }
  .tile-tinted.variant-outline:not(.on-picture) {
    background: var(--color-panel);
  }
  .tile-tinted.variant-outline {
    border-color: color-mix(in srgb, var(--module-tint) 90%, transparent);
  }
  :global(:root[data-theme='light']) .tile-tinted {
    --module-tint: oklch(from var(--module-color) 0.52 c h);
  }
  /* Over a picture the icon sits on the black scrim in both themes, so it
     takes the dark theme's clamp there. */
  :global(:root[data-theme='light']) .tile-tinted.on-picture .tile-glyph {
    color: oklch(from var(--module-color) max(l, 0.62) c h);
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
