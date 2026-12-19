<script lang="ts">
  import { DotsSixVerticalIcon, ImageIcon, PlugIcon, TagIcon } from 'phosphor-svelte';
  import type { Snippet } from 'svelte';
  import type { DrawerPluginSize, PluginInfo } from '../../lib/engine/types';
  import RowButton from '../../lib/components/RowButton.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import { patchCoverBox } from './drawerPicture';
  import TileCorner from './TileCorner.svelte';

  /**
   * One plugin in the module drawer at medium size and up, drawn like a patch
   * tile (PatchTile) and so like a module card with its cover showing: the
   * plugin's picture fills the tile, and its name and one line below it sit
   * on the black scrim. Every tile at a size is one box (`patchCoverBox`, the
   * patch tiles' box), so a row of plugins lines up as a row of patches does
   * — a wide equaliser is cropped at its sides and a narrow pedal top and
   * bottom, rather than either deciding how wide its tile is. A plugin with
   * no picture yet keeps a quiet placeholder above its name.
   *
   * The line below the name is the plugin's tags, else its maker. A click
   * on the tile opens its tag menu. The ⋯ and the star sit in its top-right
   * corner (TileCorner); the menu holds Tags… and, where pictures can be
   * changed, Picture…. A right-click opens the same menu. The small size's
   * one-line chips are the drawer's own, not this.
   */
  interface Props {
    plugin: PluginInfo;
    /** The size switch's choice, medium or larger. */
    size: Exclude<DrawerPluginSize, 'small'>;
    /** The copy of the plugin's picture that covers this tile (the drawer
        picks it, see drawerPicture.ts); absent while it has none. */
    picture?: string;
    /** The picture shown large in the tooltip, at medium only. */
    tooltipImage?: string;
    /** Its size, so the tooltip's box takes the picture's shape. */
    tooltipImageSize?: { width: number; height: number };
    /** A legacy plugin's file extension (legacyPlugins.ts), badged beside
        the name. */
    legacyExtension?: string;
    tags?: readonly string[];
    favorite?: boolean;
    onToggleFavorite?: () => void;
    /** Pulse: the drawer was asked to show this plugin (see reveal.ts). */
    revealed?: boolean;
    /** Whether a click on the tile opens its tag menu: only while the drawer
        shows its tag filters (`AppSettings.drawerTagRow`), so someone who
        never tags is not handed a tag prompt for clicking a picture. The ⋯
        menu's Tags… is there either way. */
    clickToTag?: boolean;
    onDragStart: (e: DragEvent) => void;
    onDragEnd: () => void;
    /** The drawer's tag menu, rendered with the trigger class given. */
    tagMenu: Snippet<[string]>;
    /** The picture menu (PluginPictureMenu), likewise; absent where the
        engine cannot change pictures. */
    pictureMenu?: Snippet<[string]>;
  }

  let {
    plugin,
    size,
    picture,
    tooltipImage,
    tooltipImageSize,
    legacyExtension,
    tags = [],
    favorite = false,
    onToggleFavorite,
    revealed = false,
    clickToTag = false,
    onDragStart,
    onDragEnd,
    tagMenu,
    pictureMenu,
  }: Props = $props();

  const box = $derived(patchCoverBox(size)!);

  /** The picture failed to load; reset when a different copy is handed in. */
  let pictureFailed = $derived.by(() => {
    void picture;
    return false;
  });
  const shownPicture = $derived(pictureFailed ? undefined : picture);

  const subline = $derived(tags.length > 0 ? tags.join(' · ') : plugin.manufacturer);

  let tileEl = $state<HTMLElement>();
  let corner = $state<TileCorner>();

  /** Press one of the tile's unseen anchors (see the markup), so a panel
      opened from the menu or a click hangs from the tile either way. */
  function press(selector: string) {
    tileEl?.querySelector<HTMLElement>(selector)?.click();
  }

  /** A click on the tile itself opens its tag menu (while `clickToTag`); its
      buttons keep theirs. */
  function clickTile(e: MouseEvent) {
    if (!clickToTag || (e.target as Element | null)?.closest('button')) return;
    press('[data-tag-menu]');
  }

  function contextMenu(e: MouseEvent) {
    if (corner === undefined) return;
    e.preventDefault();
    corner.openMenu();
  }
</script>

<!-- The click opens the tag menu; the menu's Tags… is the keyboard's way to
     the same place, and the drag is the tile's real gesture. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div
  class={[
    'plugin-tile drawer-tile group relative flex flex-none cursor-grab flex-col overflow-hidden rounded-xl border bg-panel select-none',
    shownPicture && 'on-picture',
    revealed && 'animate-reveal-pulse',
  ]}
  style:width="{box.width}px"
  style:height="{box.height}px"
  data-reveal-id={plugin.id}
  bind:this={tileEl}
  draggable="true"
  ondragstart={onDragStart}
  ondragend={onDragEnd}
  onclick={clickTile}
  oncontextmenu={contextMenu}
  role="listitem"
  aria-label={plugin.name}
  {@attach tooltip(
    clickToTag ? 'Drag to add or replace · click to tag' : 'Drag to add or replace',
    {
      image: tooltipImage,
      imageSize: tooltipImageSize,
    },
  )}
>
  <!-- The cover, as on a patch tile: a plain lazy image of the copy the
       drawer picked for this box. -->
  <span class="tile-cover" aria-hidden="true">
    {#if shownPicture}
      <img
        src={shownPicture}
        alt=""
        loading="lazy"
        decoding="async"
        draggable="false"
        onerror={() => (pictureFailed = true)}
      />
    {:else}
      <span class="tile-placeholder">
        <PlugIcon size={Math.round(box.height * 0.2)} />
      </span>
    {/if}
  </span>

  <div class="tile-caption flex min-w-0 flex-col gap-0.5 px-2.5 pb-2">
    <div class="flex min-w-0 items-center gap-1.5">
      <span
        class="min-w-0 flex-1 truncate text-[length:var(--drawer-font-title,.8rem)] leading-tight font-semibold tracking-[.2px] text-ink"
        >{plugin.name}</span
      >
      {#if plugin.format === 'legacy' && legacyExtension}
        <!-- The one thing that distinguishes a legacy plugin from a VST3 of
             the same name: what its file is called. -->
        <span
          class="flex-none rounded-sm border border-ink/25 px-1 font-mono text-[.6rem] leading-[1.3] text-muted"
          >{legacyExtension}</span
        >
      {/if}
    </div>
    {#if subline}
      <span
        class={[
          'min-w-0 truncate text-[length:var(--drawer-font-label,.7rem)]',
          tags.length > 0 ? 'text-ink/75' : 'text-muted',
        ]}>{subline}</span
      >
    {/if}
  </div>

  <!-- Unseen anchors the size of the tile for the panels the menu opens: the tag
       menu (a click on the tile presses it too) and the picture menu. Hidden
       with `visibility`, which keeps their box to hang a panel from (above or
       below the tile, as the room allows) and keeps them out of the tab order
       and the pointer's way; the menu is the keyboard's way to them. -->
  {@render tagMenu('tile-anchor')}
  {@render pictureMenu?.('tile-anchor')}

  <TileCorner bind:this={corner} name={plugin.name} {favorite} {onToggleFavorite}>
    {#snippet menu(close)}
      <RowButton role="menuitem" dense onclick={close(() => press('[data-tag-menu]'))}>
        <TagIcon size={15} weight={tags.length > 0 ? 'fill' : 'regular'} aria-hidden="true" />
        <span class="flex-1 truncate">Tags…</span>
      </RowButton>
      {#if pictureMenu}
        <RowButton role="menuitem" dense onclick={close(() => press('[data-picture-menu]'))}>
          <ImageIcon size={14} aria-hidden="true" />
          <span class="flex-1 truncate">Picture…</span>
        </RowButton>
      {/if}
    {/snippet}
  </TileCorner>
</div>

<style>
  /* The no-op transform is the drag-ghost fix PatchTile explains. */
  .plugin-tile {
    transform: translate(0, 0);
    border-color: color-mix(in srgb, var(--color-ink) 14%, transparent);
    transition: border-color 0.15s ease;
  }
  .plugin-tile:hover {
    border-color: color-mix(in srgb, var(--color-ink) 32%, transparent);
  }
  /* One of its panels is open: the ring PatchTile draws. */
  .plugin-tile:has(:global([aria-expanded='true'])) {
    box-shadow:
      0 0 0 2px var(--drawer-accent, var(--color-accent)),
      0 0 0 4px color-mix(in srgb, var(--drawer-accent, var(--color-accent)) 25%, transparent);
  }
  :global(:root[data-theme='light']) .plugin-tile {
    --color-panel: rgb(238 242 247 / 0.94);
    --color-panel-solid: #eef2f7;
  }

  /* The cover and its scrim: PatchTile's, which explains both. */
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
  .tile-placeholder {
    display: flex;
    height: calc(100% - 2.75rem);
    align-items: center;
    justify-content: center;
    color: color-mix(in srgb, var(--color-ink) 24%, transparent);
  }
  .tile-caption {
    position: relative;
    margin-top: auto;
  }
  .on-picture .tile-caption {
    padding-top: 1.5rem;
    background: linear-gradient(to top, rgb(0 0 0 / 0.86), rgb(0 0 0 / 0.55) 60%, transparent);
    --color-ink: #ffffff;
    --color-muted: rgb(255 255 255 / 0.72);
  }

  .plugin-tile :global(.tile-anchor) {
    position: absolute;
    inset: 0;
    width: auto;
    height: auto;
    padding: 0;
    visibility: hidden;
  }
</style>
