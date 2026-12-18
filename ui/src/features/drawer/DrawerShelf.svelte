<script lang="ts">
  import { ArrowClockwiseIcon, MagnifyingGlassIcon, WarningIcon } from 'phosphor-svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { BlacklistedPlugin, DrawerPluginSize } from '../../lib/engine/types';
  import { MAX_DRAWER_HEIGHT, MIN_DRAWER_HEIGHT } from '../../lib/engine/appSettings';
  import Button from '../../lib/components/Button.svelte';
  import TextField from '../../lib/components/TextField.svelte';
  import type { DrawerFormatFilter } from './drawerTree';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import BrowseTone3000Tile from '../tone3000/BrowseTone3000Tile.svelte';
  import SegmentedControl from '../../lib/components/SegmentedControl.svelte';

  /**
   * The drawer's lid: the grab bar and the header row, the part that stays
   * when everything below is collapsed away.
   *
   * It holds the controls worth reaching with the drawer shut — the route to
   * TONE3000 (which they require be reachable from anywhere their tones are
   * shown), the filter, the plugin-type and size switches, and the rescan
   * that decides what reopening will show.
   *
   * The whole band is the resize control, not just the grip: a 16px strip is a
   * hard thing to hit, and the shelf already reads as the drawer's movable
   * edge. So `shelfAttrs` — DrawerResize's pointer handlers — is spread on the
   * band itself, which is what its pointer capture and its stand-down-over-
   * controls test both depend on. The grip keeps the keyboard, the aria and
   * the tooltip.
   */
  interface Props {
    /** DrawerResize's pointer handlers, spread verbatim on the band — see its
        markup contract. */
    shelfAttrs: HTMLAttributes<HTMLDivElement>;
    onResizeKeydown: (e: KeyboardEvent) => void;
    /** The band's measured height: `collapsedHeight` is exactly this box, and
        it moves with the chrome type scale and with the container queries
        below, so it is read rather than assumed. */
    onMeasure: (px: number) => void;
    collapsed: boolean;
    /** Only for the separator's aria-valuenow. */
    shownHeight: number;
    filter: string;
    /** The filter field took focus. Typing into a filter whose results sit
        behind a collapsed drawer would narrow a list nobody can see, so the
        drawer opens on the way in (issue #58). */
    onFilterFocus: () => void;
    /** The plugins section's type filter, a switch in the header, or
        undefined when there is only one format to show. The older format is labelled by its extension and
        never by name (legacyPlugins.ts). */
    formatToggle?: {
      value: DrawerFormatFilter;
      legacyExtension: string;
      onSelect: (value: DrawerFormatFilter) => void;
    };
    /** The drawer's size (`AppSettings.drawerPluginSize`), a switch in the
        header: how large it draws its pictures, the Plugins section's and
        the patch tiles' alike. */
    sizeSwitch: {
      value: DrawerPluginSize;
      onSelect: (size: DrawerPluginSize) => void;
    };
    blacklisted: BlacklistedPlugin[];
    onManageBlacklist: () => void;
    /** The scan button's own words and its aria-label — the narrow header
        shows only the latter. */
    scanLabel: string;
    /** Whether any plugin is known: with none, Rescan keeps its words. */
    hasPlugins: boolean;
    scanning: boolean;
    onScan: () => void;
    onBrowseTone3000: () => void;
    namPluginId?: string;
    onDragStart: (payload: { pluginId: string; patchId?: string; tone3000?: boolean }) => void;
    onDragEnd: () => void;
    browseRevealed: boolean;
  }

  let {
    shelfAttrs,
    onResizeKeydown,
    onMeasure,
    collapsed,
    shownHeight,
    filter = $bindable(),
    onFilterFocus,
    formatToggle,
    sizeSwitch,
    blacklisted,
    onManageBlacklist,
    scanLabel,
    hasPlugins,
    scanning,
    onScan,
    onBrowseTone3000,
    namPluginId,
    onDragStart,
    onDragEnd,
    browseRevealed,
  }: Props = $props();
</script>

<div
  class="drawer-shelf flex flex-none flex-col"
  bind:clientHeight={null, (px) => onMeasure(px ?? 0)}
  {...shelfAttrs}
>
  <!-- The grip riding the drawer's top edge — the window-splitter pattern:
       a focusable separator whose arrow keys set the drawer's height and
       whose click toggles the collapse. The pointer drag is the band's
       (above); this is where it is announced and where the keyboard reaches
       it. Svelte's a11y lint doesn't know the focusable-splitter variant of
       the separator role, hence the two ignores. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="drawer-resize-handle"
    role="separator"
    aria-orientation="horizontal"
    aria-label={collapsed
      ? 'Expand the module drawer'
      : 'Resize the module drawer — click to collapse'}
    aria-valuenow={shownHeight}
    aria-valuemin={MIN_DRAWER_HEIGHT}
    aria-valuemax={MAX_DRAWER_HEIGHT}
    tabindex="0"
    {@attach tooltip(collapsed ? 'Expand — drag or click' : 'Drag to resize · click to collapse')}
    onkeydown={onResizeKeydown}
  >
    <!-- Always-visible grip pill: the same "this edge moves" language as the
         module title bar's grab line, so resizability reads without a hover. -->
    <span class="drawer-grip-line" aria-hidden="true"></span>
  </div>
  <!-- The header sets its own control type scale and padding — the drawer's
       chrome sat a rung smaller than the rest of the app's and read as a
       hairline. Custom properties cross the component boundary; classes would
       not. -->
  <header
    class="drawer-head flex flex-none items-center gap-3 px-3 pb-2.5 [--ctl-pad-x:.6rem] [--ctl-pad-y:.34rem] [--ctl-text-sm:.76rem] [--ctl-text:.76rem]"
  >
    <!-- The T2 header, left to right: the search, which is what the drawer
         is for; then what it is showing (plugin type, card size); then the
         ways to get more (TONE3000, a rescan). -->
    <div class="filter-field relative flex-none">
      <MagnifyingGlassIcon
        size={13}
        weight="bold"
        aria-hidden="true"
        class="pointer-events-none absolute top-1/2 left-2.5 z-10 -translate-y-1/2 text-muted"
      />
      <TextField
        bind:value={filter}
        size="sm"
        clearable
        class="w-full"
        placeholder="Search patches and plugins"
        aria-label="Search patches and plugins"
        onfocus={onFilterFocus}
      />
    </div>
    {#if blacklisted.length > 0}
      <button
        type="button"
        class="flex flex-none cursor-pointer items-center gap-1 text-[.74rem] text-warn hover:underline"
        onclick={onManageBlacklist}
      >
        <WarningIcon size={13} weight="fill" aria-hidden="true" />
        {blacklisted.length}
        <span class="skip-label">{blacklisted.length === 1 ? 'plugin' : 'plugins'} skipped</span>
      </button>
    {/if}
    <span class="ml-auto flex flex-none items-center gap-2.5">
      <!-- Both switches in plain sight: what the drawer is showing reads
           without opening anything. -->
      {#if formatToggle}
        <SegmentedControl
          label="Plugin type"
          class="format-switch"
          value={formatToggle.value}
          onSelect={formatToggle.onSelect}
          tipPlacement="bottom"
          options={[
            { value: 'all', label: 'All', tip: 'Every plugin' },
            { value: 'vst3', label: 'VST3', tip: 'VST3 plugins only' },
            {
              value: 'legacy',
              label: formatToggle.legacyExtension,
              tip: `${formatToggle.legacyExtension} plugins only`,
            },
          ]}
        />
      {/if}
      <SegmentedControl
        label="Card size"
        value={sizeSwitch.value}
        onSelect={sizeSwitch.onSelect}
        tipPlacement="bottom"
        options={[
          { value: 'small', label: 'S', ariaLabel: 'Small', tip: 'Small: names only' },
          { value: 'medium', label: 'M', ariaLabel: 'Medium', tip: 'Medium' },
          { value: 'large', label: 'L', ariaLabel: 'Large', tip: 'Large' },
          { value: 'xlarge', label: 'XL', ariaLabel: 'Extra large', tip: 'Extra large' },
        ]}
      />
      <BrowseTone3000Tile
        onOpen={onBrowseTone3000}
        {namPluginId}
        {onDragStart}
        {onDragEnd}
        revealed={browseRevealed}
      />
      <!-- A square icon button once there are plugins to rescan; with none,
           the words, since "Scan for plugins" is then the drawer's first
           step and an arrow alone would not say so. The aria-label and
           tooltip carry the words either way. -->
      <Button
        size="sm"
        class={['scan-btn gap-1.5', hasPlugins && 'scan-icon-only']}
        onclick={onScan}
        disabled={scanning}
        aria-label={scanLabel}
        tip={scanLabel}
        tipPlacement="bottom"
      >
        <span class="ctl-icon">
          <ArrowClockwiseIcon size={13} weight="bold" aria-hidden="true" />
        </span>
        {#if !hasPlugins}<span class="scan-label">{scanLabel}</span>{/if}
      </Button>
    </span>
  </header>
</div>

<style>
  /* The shelf reads as the drawer's fixed lid rather than as the first row of
     the list: a slightly raised wash over the chrome, closed by a hairline and
     a soft drop shadow so the list below looks like it slides under it. It has
     to carry that on its own — it is the whole drawer when collapsed, and a
     band the same colour as the rack canvas beneath would have nothing to say
     it is a surface at all. */
  .drawer-shelf {
    position: relative;
    z-index: 1;
    /* The whole band is the drag surface, so it says so everywhere the
       pointer is not over a control of its own. */
    cursor: ns-resize;
    touch-action: none;
    background: linear-gradient(
      to bottom,
      color-mix(in srgb, var(--color-ink) calc(7% * var(--ink-k)), transparent),
      color-mix(in srgb, var(--color-ink) calc(3.5% * var(--ink-k)), transparent)
    );
    border-bottom: 1px solid var(--edge-hair);
    /* --color-void, not a literal black: it carries its own alpha in light, so
       the same declaration lands there as a fraction of this weight instead of
       painting dark's full drop shadow across a white list. */
    box-shadow: 0 4px 10px -6px color-mix(in srgb, var(--color-void) 45%, transparent);
  }
  /* The veil idiom inverts here. An ink wash lifts a surface out of dark's
     near-black, but the same wash over near-white chrome *sinks* it — which is
     what turned the lid into a grey band sitting darker than the list it is
     meant to float above. Light lifts with --color-lit instead, and the lid is
     then the whitest thing in the drawer, closed by the hairline below it. */
  :global(:root[data-theme='light']) .drawer-shelf {
    background: linear-gradient(
      to bottom,
      color-mix(in srgb, var(--color-lit) 85%, transparent),
      color-mix(in srgb, var(--color-lit) 45%, transparent)
    );
    /* And no cast shadow at all. Dark needs one because a hairline between two
       near-black surfaces states an edge but not which side is on top; here the
       lid is already the whitest band on screen and the hairline below it does
       the whole job, so any dark smear under it only reads as grime. */
    box-shadow: none;
  }
  /* cursor is inherited, so the controls the resize gesture stands down over
     (SHELF_CONTROLS) must say what they are instead of showing the band's
     resize arrows. Stated outright rather than reverted: these outrank the
     utility classes that would otherwise answer, so rolling back lands on the
     user-agent default rather than on the cursor the control chose. */
  .drawer-shelf :global(:is(button, select, a, label)) {
    cursor: pointer;
  }
  .drawer-shelf :global(:is(input, textarea)) {
    cursor: text;
  }
  .drawer-shelf :global([draggable='true']) {
    cursor: grab;
  }
  .drawer-shelf :global([draggable='true']:active) {
    cursor: grabbing;
  }
  .drawer-shelf :global(button:disabled) {
    cursor: default;
  }

  /* The header degrades against its own width, not the viewport's: it is a
     container query because the drawer sits inside a chrome-scale zoom, so a
     media query would be answering about the wrong pixels. The filter gives
     way continuously (see .filter-field), the words on Scan and on the
     skipped-plugins warning at one step (the icons still read), and the type
     switch below that, the one control a player rarely needs on a narrow
     drawer. */
  .drawer-head {
    container-type: inline-size;
  }

  /* A share of the header rather than a ladder of fixed widths: the field is
     the one thing here that is useful at any size, so it takes what is left
     and keeps shrinking, floored where the placeholder gives up and capped so
     a wide drawer does not hand it half the row. */
  .filter-field {
    width: clamp(7rem, 30cqi, 20rem);
  }
  /* Room for the magnifier drawn over the field's left edge. */
  .filter-field :global(input) {
    padding-left: 1.85rem;
  }

  /* On a narrow header the TONE3000 tile gives up its caption and keeps the
     wordmark, which is the half that says what it opens — so the filter
     keeps its room at every width. */
  @container (max-width: 40rem) {
    /* Collapsed rather than removed: the caption's line box is what sets the
       tile's height (the wordmark is shorter), so it stays in flow at zero
       width and only the gap before it is taken back. */
    .drawer-head :global(.t3k-label) {
      max-width: 0;
      margin-left: -0.5rem;
    }
    .drawer-head :global(.t3k-tile) {
      padding-right: 0.6rem;
    }
  }

  /* One height for every control in the row — field, switches, the TONE3000
     tile and Rescan — so the header reads as a single band rather than as
     controls of four different families. Set here rather than as classes:
     a clearable TextField spends its `class` on the wrapper, and the
     switches and the tile own their own sizing. */
  .drawer-head {
    --head-control-h: 1.95rem;
  }
  .filter-field :global(input),
  .drawer-head :global([role='group']),
  .drawer-head :global(.t3k-tile),
  .drawer-head :global(.scan-btn) {
    box-sizing: border-box;
    height: var(--head-control-h);
  }
  .filter-field :global(input) {
    padding-block: 0;
  }
  /* Rescan alone is square. */
  .drawer-head :global(.scan-icon-only) {
    width: var(--head-control-h);
    padding-inline: 0;
    justify-content: center;
  }

  /* An icon boxed to the text's own line height: the button is then exactly
     as tall with the label as without it, and equal padding on all four
     sides makes the labelless state square with no measured height to keep
     in step with the type scale. */
  .ctl-icon {
    display: grid;
    place-items: center;
    width: 1lh;
    height: 1lh;
  }

  @container (max-width: 30rem) {
    .scan-label,
    .skip-label {
      display: none;
    }
    /* Both paddings from the one custom property — square, and it follows
       the size prop rather than restating its numbers. */
    .drawer-head :global(.scan-btn) {
      padding-inline: var(--ctl-pad-y);
    }
  }
  @container (max-width: 26rem) {
    .drawer-head :global(.format-switch) {
      display: none;
    }
  }

  /* An in-flow band at the drawer's top, drawn exactly like the module title
     bar's grab strip — same grip line, same clear space around it — because
     both mean the same thing: take this edge and move it. The ::before
     extends the hit area a touch past the border above. */
  .drawer-resize-handle {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    height: 1rem;
    cursor: ns-resize;
    touch-action: none;
    outline: none;
  }
  .drawer-resize-handle::before {
    content: '';
    position: absolute;
    top: -5px;
    right: 0;
    left: 0;
    height: 6px;
  }
  .drawer-grip-line {
    width: 2rem;
    height: 3px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-ink) 28%, transparent);
    transition: background 0.2s ease;
  }
  /* The whole shelf lights the grip, because the whole shelf is the handle —
     hovering the band and hovering the pill are the same gesture, so they
     answer the same. The tooltip stays on the pill alone: it is the one spot
     small enough that pointing at it is a question, where a tip following the
     pointer across the header would be in the way of the controls there. */
  .drawer-shelf:hover .drawer-grip-line,
  .drawer-shelf:active .drawer-grip-line,
  .drawer-resize-handle:focus-visible .drawer-grip-line {
    background: color-mix(in srgb, var(--color-accent) 70%, var(--color-ink));
  }
</style>
