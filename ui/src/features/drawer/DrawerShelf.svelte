<script lang="ts">
  import { ArrowClockwiseIcon, MagnifyingGlassIcon, StarIcon, WarningIcon } from 'phosphor-svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type {
    BlacklistedPlugin,
    DrawerPluginSize,
    DrawerTabKey,
    FavoritesSort,
  } from '../../lib/engine/types';
  import { MAX_DRAWER_HEIGHT, MIN_DRAWER_HEIGHT } from '../../lib/engine/appSettings';
  import TextField from '../../lib/components/TextField.svelte';
  import type { DrawerFormatFilter } from './drawerTree';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import DrawerViewMenu from './DrawerViewMenu.svelte';

  /**
   * The drawer's lid: the grab bar and the header row, the part that stays
   * when everything below is collapsed away.
   *
   * One row, the controls worth reaching with the drawer shut: on the left
   * the tabs, which say what the list below is — Favourites first while
   * anything is starred, then Patches and Plugins; on the
   * right the search and the view menu, behind which sits everything set once and left alone —
   * size, plugin type, rescan, skipped plugins, tag editing. The tag chips
   * are the list's, not the lid's: they sit on the row under it.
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
    /** The open tab, how many items each holds in all, and — while
        a search is typed — how many the *other* tabs found, which is the one
        thing a search on a single tab would otherwise hide. Favourites has a
        tab only while its count is more than none. */
    tabs: {
      open: DrawerTabKey;
      counts: Record<DrawerTabKey, number>;
      hits?: Partial<Record<DrawerTabKey, number>>;
      onSelect: (tab: DrawerTabKey) => void;
    };
    filter: string;
    /** The filter field took focus. Typing into a filter whose results sit
        behind a collapsed drawer would narrow a list nobody can see, so the
        drawer opens on the way in (issue #58). */
    onFilterFocus: () => void;
    /** The Plugins tab's type filter, a switch in the view menu, or
        undefined when there is only one format to show. The older format is
        labelled by its extension and never by name (legacyPlugins.ts). */
    formatToggle?: {
      value: DrawerFormatFilter;
      legacyExtension: string;
      onSelect: (value: DrawerFormatFilter) => void;
    };
    /** The drawer's size (`AppSettings.drawerPluginSize`), a switch in the
        view menu: how large it draws its pictures, the plugin tiles' and the
        patch tiles' alike. */
    sizeSwitch: {
      value: DrawerPluginSize;
      onSelect: (size: DrawerPluginSize) => void;
    };
    blacklisted: BlacklistedPlugin[];
    onManageBlacklist: () => void;
    /** The rescan item's words. */
    scanLabel: string;
    scanning: boolean;
    onScan: () => void;
    /** Undefined while there are no tags to edit. */
    onEditTags?: () => void;
    /** Whether the tag row shows, a switch in the view menu. */
    tagRow: { value: boolean; onChange: (value: boolean) => void };
    /** The Favourites tab's order, a switch in the view menu while that tab
        is open. */
    favoritesOrder?: { value: FavoritesSort; onSelect: (sort: FavoritesSort) => void };
  }

  let {
    shelfAttrs,
    onResizeKeydown,
    onMeasure,
    collapsed,
    shownHeight,
    tabs,
    filter = $bindable(),
    onFilterFocus,
    formatToggle,
    sizeSwitch,
    blacklisted,
    onManageBlacklist,
    scanLabel,
    scanning,
    onScan,
    onEditTags,
    tagRow,
    favoritesOrder,
  }: Props = $props();

  const TABS = [
    ['favorites', 'Favourites'],
    ['patches', 'Patches'],
    ['plugins', 'Plugins'],
  ] as const satisfies readonly (readonly [DrawerTabKey, string])[];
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
    class="drawer-head flex flex-none items-end gap-2.5 px-3 [--ctl-pad-x:.6rem] [--ctl-pad-y:.34rem] [--ctl-text-sm:.76rem] [--ctl-text:.76rem]"
  >
    <!-- What the list below is: the tabs standing on the lid's bottom edge,
         the open one underlined in the accent. A tab is also the way back in
         from a collapsed drawer. -->
    <div class="drawer-tabs flex flex-none items-end gap-1" role="tablist" aria-label="Drawer">
      {#each TABS.filter(([key]) => key !== 'favorites' || tabs.counts.favorites > 0) as [key, label] (key)}
        {@const open = tabs.open === key}
        {@const hits = open ? undefined : tabs.hits?.[key]}
        <!-- The wrapper is the tab as drawn (the underline, the hover wash);
             the press is the tab as the keyboard and a reader know it. Split
             so the open Plugins tab can carry buttons of its own beside it. -->
        <span class={['drawer-tab', open && 'is-open']}>
          <button
            type="button"
            role="tab"
            aria-selected={open}
            class="tab-press"
            onclick={() => tabs.onSelect(key)}
          >
            {#if key === 'favorites'}
              <StarIcon size={13} weight="fill" class="-mr-0.5 text-hot" aria-hidden="true" />
            {/if}
            {label}
            <span class="tab-count tabular-nums">{tabs.counts[key]}</span>
            {#if hits}
              <!-- The other tab's matches for the search being typed: a search
                   reads one tab at a time, and this is what says it is worth
                   looking at the other. -->
              <span
                class="tab-hits tabular-nums"
                {@attach tooltip(`${hits} ${hits === 1 ? 'match' : 'matches'} here`)}>{hits}</span
              >
            {/if}
          </button>
          {#if key === 'plugins'}
            <!-- The Plugins tab rescans in place, open or not: the count beside
                 it is what a scan changes, and a plugin missing from the list
                 is the moment someone looks for the scan. The skipped plugins
                 come first in amber, being the usual reason one is missing.
                 Neither is in the view menu. -->
            <span class="tab-tools">
              {#if blacklisted.length > 0}
                <button
                  type="button"
                  class="tab-tool tab-skipped"
                  onclick={onManageBlacklist}
                  aria-label="{blacklisted.length} {blacklisted.length === 1
                    ? 'plugin'
                    : 'plugins'} skipped"
                  {@attach tooltip(
                    `${blacklisted.length} ${blacklisted.length === 1 ? 'plugin' : 'plugins'} skipped by the last scan`,
                  )}
                >
                  <WarningIcon size={12} weight="fill" aria-hidden="true" />{blacklisted.length}
                </button>
              {/if}
              <button
                type="button"
                class={['tab-tool tab-scan', scanning && 'is-scanning']}
                disabled={scanning}
                onclick={onScan}
                aria-label={scanning ? 'Scanning' : scanLabel}
                {@attach tooltip(
                  scanning ? 'Scanning…' : scanLabel === 'Rescan' ? 'Rescan plugins' : scanLabel,
                )}
              >
                <ArrowClockwiseIcon
                  size={13}
                  weight="bold"
                  class={[scanning && 'animate-spin']}
                  aria-hidden="true"
                />
              </button>
            </span>
          {/if}
        </span>
      {/each}
    </div>
    <span class="head-tools ml-auto flex min-w-0 items-center gap-2">
      <div class="filter-field relative min-w-0">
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
          placeholder={`Search ${TABS.find(([key]) => key === tabs.open)![1].toLowerCase()}`}
          aria-label="Search patches and plugins"
          onfocus={onFilterFocus}
        />
      </div>
      <DrawerViewMenu
        size={sizeSwitch.value}
        onSelectSize={sizeSwitch.onSelect}
        {formatToggle}
        {onEditTags}
        {tagRow}
        {favoritesOrder}
      />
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
     media query would be answering about the wrong pixels. The search gives
     way continuously (see .filter-field); the tabs and the view menu never
     do. */
  .drawer-head {
    container-type: inline-size;
    --head-control-h: 1.95rem;
  }

  /* The tabs stand on the lid's bottom hairline: the open one's underline is
     drawn over it (the negative margin), so tab and edge read as one line. */
  .drawer-tab {
    display: flex;
    align-items: center;
    margin-bottom: -1px;
    border-bottom: 2px solid transparent;
    border-radius: 0.4rem 0.4rem 0 0;
    font-size: 0.86rem;
    font-weight: 600;
    white-space: nowrap;
    color: color-mix(in srgb, var(--color-ink) 50%, transparent);
    transition:
      color 120ms ease,
      background-color 120ms ease;
  }
  .drawer-tab:hover {
    color: color-mix(in srgb, var(--color-ink) 82%, transparent);
    background: color-mix(in srgb, var(--color-ink) calc(3.5% * var(--ink-k, 1)), transparent);
  }
  .drawer-tab.is-open {
    color: var(--color-ink);
    border-bottom-color: var(--color-accent);
  }
  .tab-press {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.5rem 0.7rem 0.6rem;
    border-radius: inherit;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .tab-press:focus-visible {
    outline: var(--focus-ring);
    outline-offset: -2px;
  }
  /* The open Plugins tab's own buttons: the ↻ faint until the tab is
     hovered, so the tab still reads as a tab first. */
  .tab-tools {
    display: flex;
    align-items: center;
    gap: 0.1rem;
    margin-left: -0.4rem;
    padding: 0 0.4rem 0.1rem 0;
  }
  .tab-tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    min-width: 1.4rem;
    height: 1.4rem;
    padding: 0 0.25rem;
    border-radius: 0.35rem;
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--color-muted);
    cursor: pointer;
    transition:
      color 120ms ease,
      background-color 120ms ease,
      opacity 120ms ease;
  }
  .tab-tool:hover:not(:disabled) {
    color: var(--color-ink);
    background: color-mix(in srgb, var(--color-ink) calc(10% * var(--ink-k, 1)), transparent);
  }
  .tab-tool:focus-visible {
    outline: var(--focus-ring);
    outline-offset: -1px;
  }
  .tab-scan {
    opacity: 0.6;
  }
  .drawer-tab:hover .tab-scan,
  .tab-scan:focus-visible,
  .tab-scan.is-scanning {
    opacity: 1;
  }
  .tab-scan.is-scanning {
    color: var(--color-accent);
    cursor: default;
  }
  .tab-skipped,
  .tab-skipped:hover:not(:disabled) {
    color: var(--color-hot);
  }
  .tab-skipped:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-hot) 14%, transparent);
  }
  .tab-count {
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--color-muted);
    background: color-mix(in srgb, var(--color-ink) calc(8% * var(--ink-k, 1)), transparent);
  }
  .drawer-tab.is-open .tab-count {
    color: var(--color-ink);
    background: color-mix(in srgb, var(--color-accent) 18%, transparent);
  }
  .tab-hits {
    margin-left: -0.15rem;
    padding: 0.05rem 0.35rem;
    border-radius: 999px;
    font-size: 0.66rem;
    font-weight: 700;
    color: var(--color-accent-ink);
    background: var(--color-accent);
  }

  /* The tools sit centred in the band above the hairline the tabs stand on. */
  .head-tools {
    padding-bottom: 0.5rem;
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

  /* One height for the field and the view button. Set here rather than as
     classes: a clearable TextField spends its `class` on the wrapper. */
  .filter-field :global(input),
  .drawer-head :global(.view-btn) {
    box-sizing: border-box;
    height: var(--head-control-h);
  }
  .filter-field :global(input) {
    padding-block: 0;
  }
  .drawer-head :global(.view-btn) {
    width: var(--head-control-h);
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
