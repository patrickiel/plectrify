<script lang="ts">
  import { CaretLeftIcon, CaretRightIcon, PlusIcon, XIcon } from 'phosphor-svelte';
  import { onDestroy, onMount } from 'svelte';
  import Card from '../../lib/components/Card.svelte';
  import IconButton from '../../lib/components/IconButton.svelte';
  import menu from '../../lib/components/optionsMenu.module.css';
  import SegmentedControl from '../../lib/components/SegmentedControl.svelte';
  import Select from '../../lib/components/Select.svelte';
  import type { EngineBridge } from '../../lib/engine/EngineBridge';
  import type { AppSettings, Rig } from '../../lib/engine/types';
  import {
    BACKGROUND_FILTERS,
    BACKGROUND_FILTER_NAMES,
    BUILTIN_BACKGROUNDS,
    DEFAULT_BACKGROUND_BLUR,
    DEFAULT_BACKGROUND_DIM,
    LIVE_BACKGROUNDS,
    MAX_BACKGROUND_BLUR,
    MAX_BACKGROUND_DIM,
    PULSE_DECAY_MS,
    PULSE_DEPTH,
    PULSE_SENSITIVITY,
    builtinPreviewUrl,
    describeBackgroundError,
    livePreviewUrl,
    normalizeBackgroundFilter,
    withoutCustom,
    type CustomBackground,
  } from '../../lib/engine/rackBackground';

  /**
   * Settings → Background (issue #92): what sits behind the rack, for every
   * rig or for the one playing now, how far it is dimmed, and a retro filter.
   *
   * Every choice is a tile showing a small preview, never the full picture:
   * the built-in ones ship 480×270 copies, the live effects a still each, and
   * the engine makes one for every image the user adds.
   */
  interface Props {
    engine: EngineBridge;
    appSettings: AppSettings;
    onSetAppSettings: (settings: Partial<AppSettings>) => void;
  }

  let { engine, appSettings, onSetAppSettings }: Props = $props();

  const base = import.meta.env.BASE_URL;

  let customs = $state<CustomBackground[]>([]);
  let rigBackground = $state<string | undefined>(undefined);
  let rigs = $state<Rig[]>([]);
  let error = $state('');
  /** Closed until asked for: the pictures, effects and sliders are a long
      card, and Settings is mostly visited for something else. */
  let open = $state(false);
  /** Which own image is asking "remove?". */
  let confirmingRemove = $state<string | null>(null);
  /** All rigs, or the rack playing now. Opens on whichever is in force. */
  let scope = $state<'all' | 'rig'>('all');
  let scopeTouched = false;

  /** Where a choice made here goes: the setting, or the working rack (and the
      rig it was loaded from, so the look is saved with it at once). */
  let chooseFor: 'all' | 'rig' = 'all';

  onMount(() =>
    engine.subscribeBackgroundImages((images, event) => {
      customs = images;
      if (event?.error) error = describeBackgroundError(event.error);
      else if (event?.added) {
        error = '';
        choose(`custom:${event.added}`, chooseFor);
      }
    }),
  );
  onMount(() =>
    engine.subscribeRigBackground((choice) => {
      rigBackground = choice;
      if (!scopeTouched && choice !== undefined) scope = 'rig';
    }),
  );
  onMount(() => engine.subscribeRigs((list) => (rigs = list)));

  const activeRig = $derived(rigs.find((r) => r.id === appSettings.activeRigId));
  const filterIndex = $derived(BACKGROUND_FILTERS.indexOf(appSettings.rackBackgroundFilter));

  function stepFilter(by: -1 | 1): void {
    const next = BACKGROUND_FILTERS[filterIndex + by];
    if (next) onSetAppSettings({ rackBackgroundFilter: next });
  }

  /** What the rack shows now: the rig's own choice, else the global one. */
  const inForce = $derived(rigBackground ?? appSettings.rackBackground);

  /** A choice's name and preview, for the card's heading. */
  function describe(choice: string): { name: string; preview: string | null } {
    if (choice.startsWith('custom:')) {
      const image = customs.find((c) => `custom:${c.id}` === choice);
      return { name: 'Your image', preview: image?.preview ?? null };
    }
    const builtin = BUILTIN_BACKGROUNDS.find((b) => b.id === choice);
    if (builtin) return { name: builtin.name, preview: builtinPreviewUrl(builtin, base) };
    const live = LIVE_BACKGROUNDS.find((b) => b.id === choice);
    if (live) return { name: live.name, preview: livePreviewUrl(live, base) };
    return { name: 'None', preview: null };
  }
  const shown = $derived(describe(inForce));

  /** The heading's second line: what is set besides the picture. */
  const summary = $derived(
    [
      rigBackground !== undefined && 'This rig',
      inForce !== 'none' &&
        appSettings.rackBackgroundDim > 0 &&
        `Dim ${Math.round(appSettings.rackBackgroundDim * 100)}%`,
      inForce !== 'none' &&
        appSettings.rackBackgroundBlur > 0 &&
        `Blur ${appSettings.rackBackgroundBlur}px`,
      inForce !== 'none' &&
        appSettings.rackBackgroundFilter !== 'none' &&
        BACKGROUND_FILTER_NAMES[appSettings.rackBackgroundFilter],
      inForce !== 'none' && appSettings.rackBackgroundColorize && 'Colorized',
    ]
      .filter(Boolean)
      .join(' · ') || kindName(inForce),
  );

  /** The heading's second line when nothing is adjusted: what kind of thing
      is behind the rack. */
  function kindName(choice: string): string {
    if (choice.startsWith('live:')) return 'Live effect';
    if (choice.startsWith('custom:')) return 'Your own image';
    if (choice.startsWith('builtin:')) return 'Picture';
    return 'Nothing behind the rack';
  }

  type Tab = 'pictures' | 'live' | 'own';
  /** The tab holding a choice; Live, the first, when nothing is chosen. */
  function tabOf(choice: string | undefined): Tab {
    if (choice?.startsWith('builtin:')) return 'pictures';
    if (choice?.startsWith('custom:')) return 'own';
    return 'live';
  }

  /** Pulse brightens pictures only: a live effect moves by itself. */
  const pictureInForce = $derived(inForce.startsWith('builtin:') || inForce.startsWith('custom:'));

  /** Whether the look differs from the defaults, so Reset has something to
      do. Pulse has a Reset of its own. */
  const adjusted = $derived(
    appSettings.rackBackgroundDim !== DEFAULT_BACKGROUND_DIM ||
      appSettings.rackBackgroundBlur !== DEFAULT_BACKGROUND_BLUR ||
      appSettings.rackBackgroundColorize ||
      appSettings.rackBackgroundFilter !== 'none',
  );
  function resetLook(): void {
    onSetAppSettings({
      rackBackgroundDim: DEFAULT_BACKGROUND_DIM,
      rackBackgroundBlur: DEFAULT_BACKGROUND_BLUR,
      rackBackgroundColorize: false,
      rackBackgroundFilter: 'none',
    });
  }
  const pulseAdjusted = $derived(
    !appSettings.rackBackgroundPulse ||
      appSettings.rackBackgroundPulseDepth !== PULSE_DEPTH.fallback ||
      appSettings.rackBackgroundPulseDecay !== PULSE_DECAY_MS.fallback ||
      appSettings.rackBackgroundPulseSensitivity !== PULSE_SENSITIVITY.fallback,
  );
  function resetPulse(): void {
    onSetAppSettings({
      rackBackgroundPulse: true,
      rackBackgroundPulseDepth: PULSE_DEPTH.fallback,
      rackBackgroundPulseDecay: PULSE_DECAY_MS.fallback,
      rackBackgroundPulseSensitivity: PULSE_SENSITIVITY.fallback,
    });
  }

  const selected = $derived(scope === 'all' ? appSettings.rackBackground : rigBackground);
  /** Which grid shows: the one holding the current choice, until a tab is
      picked by hand. */
  let tab = $derived<Tab>(tabOf(selected));

  function choose(choice: string | undefined, target: 'all' | 'rig' = scope): void {
    if (target === 'all') {
      if (choice !== undefined) onSetAppSettings({ rackBackground: choice });
    } else {
      engine.setRigBackground(choice, activeRig?.id);
    }
  }

  function chooseImage(): void {
    chooseFor = scope;
    error = '';
    engine.chooseBackgroundImage();
  }

  function removeImage(id: string): void {
    confirmingRemove = null;
    // A choice naming the image falls back to none here; one saved in some
    // other rig resolves to none by itself when that rig is loaded.
    const global = withoutCustom(appSettings.rackBackground, id);
    if (global !== appSettings.rackBackground) onSetAppSettings({ rackBackground: global });
    if (rigBackground !== undefined && withoutCustom(rigBackground, id) !== rigBackground) {
      engine.setRigBackground('none', activeRig?.id);
    }
    engine.removeBackgroundImage(id);
  }

  // The look is mostly sliders, and every settings write rewrites settings.json,
  // so a drag is written at most five times a second and once more on release.
  type SliderKey =
    | 'rackBackgroundDim'
    | 'rackBackgroundBlur'
    | 'rackBackgroundHue'
    | 'rackBackgroundPulseDepth'
    | 'rackBackgroundPulseDecay'
    | 'rackBackgroundPulseSensitivity';
  let drafts = $state<Partial<Record<SliderKey, number>>>({});
  const dim = $derived(drafts.rackBackgroundDim ?? appSettings.rackBackgroundDim);
  const blur = $derived(drafts.rackBackgroundBlur ?? appSettings.rackBackgroundBlur);
  const hue = $derived(drafts.rackBackgroundHue ?? appSettings.rackBackgroundHue);
  const pulseDepth = $derived(
    drafts.rackBackgroundPulseDepth ?? appSettings.rackBackgroundPulseDepth,
  );
  const pulseDecay = $derived(
    drafts.rackBackgroundPulseDecay ?? appSettings.rackBackgroundPulseDecay,
  );
  const pulseSensitivity = $derived(
    drafts.rackBackgroundPulseSensitivity ?? appSettings.rackBackgroundPulseSensitivity,
  );
  const timers: Partial<Record<SliderKey, ReturnType<typeof setTimeout>>> = {};
  function setSlider(key: SliderKey, value: number, final: boolean): void {
    drafts[key] = value;
    if (final) {
      clearTimeout(timers[key]);
      delete timers[key];
      onSetAppSettings({ [key]: value });
      delete drafts[key];
      return;
    }
    if (timers[key] !== undefined) return;
    timers[key] = setTimeout(() => {
      delete timers[key];
      const draft = drafts[key];
      if (draft !== undefined) onSetAppSettings({ [key]: draft });
    }, 200);
  }
  onDestroy(() => Object.values(timers).forEach((timer) => clearTimeout(timer)));

  const filterOptions = BACKGROUND_FILTERS.map((value) => ({
    value,
    label: BACKGROUND_FILTER_NAMES[value],
  }));

  const tileClass = (active: boolean) => [
    'relative block w-full overflow-hidden rounded-[.3rem] border text-left outline-none focus-visible:ring-2 focus-visible:ring-accent',
    active
      ? 'border-accent shadow-glow-accent-sm'
      : 'border-[color-mix(in_srgb,var(--color-ink)_12%,transparent)] hover:border-[color-mix(in_srgb,var(--color-ink)_35%,transparent)]',
  ];
  const captionClass =
    'block truncate px-[.35rem] pt-[.25rem] pb-[.3rem] text-[.65rem] leading-[1.3] text-[color-mix(in_srgb,var(--color-ink)_70%,transparent)]';
  const resetClass =
    'rounded-[.2rem] px-[.3rem] text-[.68rem] text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 disabled:hover:text-muted';
  /** One group of the look's controls, under a hairline. */
  const groupClass =
    'border-t border-[color-mix(in_srgb,var(--color-ink)_8%,transparent)] pt-[.5rem] pb-[.35rem]';
  const headingClass = 'text-[.62rem] font-medium tracking-[.08em] text-muted uppercase';
  const gridClass = 'grid grid-cols-3 gap-x-[.45rem] gap-y-[.5rem] px-[.6rem]';
  /** An adjust row: label, control, value — every control the same width. */
  const rowClass =
    'grid grid-cols-[4.6rem_minmax(0,1fr)_2.6rem] items-center gap-x-[.5rem] px-[.6rem] py-[.3rem] text-[.8rem] font-medium text-control-body';
  const valueClass = 'text-right font-mono text-[.68rem] text-muted tabular-nums';
</script>

{#snippet tile(choice: string | undefined, label: string, preview: string | null)}
  <button
    type="button"
    class={tileClass(selected === choice)}
    aria-pressed={selected === choice}
    onclick={() => choose(choice)}
  >
    {#if preview}
      <img
        src={preview}
        alt=""
        loading="lazy"
        decoding="async"
        class={[
          'block aspect-video w-full object-cover',
          choice?.startsWith('live:') && 'live-preview',
        ]}
      />
    {:else}
      <!-- Nothing to show: an empty outline, as in the heading. The caption
           under it says what it is. -->
      <span class="block aspect-video w-full p-[.3rem]">
        <span
          class="block size-full rounded-[.2rem] border border-dashed border-[color-mix(in_srgb,var(--color-ink)_22%,transparent)]"
        ></span>
      </span>
    {/if}
    <span class={captionClass}>{label}</span>
  </button>
{/snippet}

<Card>
  <!-- The heading is the toggle, and says what is set while closed: the
       picture, its name, and the look over it. -->
  <button
    type="button"
    class="flex w-full items-center gap-[.6rem] px-[.6rem] py-[.5rem] text-left outline-none hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,transparent)] focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
    aria-expanded={open}
    onclick={() => (open = !open)}
  >
    <span
      class={[
        'relative block aspect-video w-[4.4rem] flex-none overflow-hidden rounded-[.25rem] border',
        shown.preview
          ? 'border-[color-mix(in_srgb,var(--color-ink)_14%,transparent)] bg-space'
          : 'border-dashed border-[color-mix(in_srgb,var(--color-ink)_22%,transparent)]',
      ]}
    >
      {#if shown.preview}
        <img
          src={shown.preview}
          alt=""
          class={['size-full object-cover', inForce.startsWith('live:') && 'live-preview']}
        />
      {/if}
      {#if appSettings.rackBackgroundColorize && shown.preview}
        <span class="absolute inset-0 mix-blend-color" style:background-color="hsl({hue} 80% 50%)"
        ></span>
      {/if}
    </span>
    <span class="flex min-w-0 flex-1 flex-col gap-[.1rem]">
      <span class="text-[.6rem] font-semibold tracking-[.14em] text-muted uppercase"
        >Background</span
      >
      <span class="truncate text-[.82rem] font-medium text-ink">{shown.name}</span>
      <span
        class="truncate text-[.66rem] text-[color-mix(in_srgb,var(--color-ink)_50%,transparent)]"
        >{summary}</span
      >
    </span>
    <CaretRightIcon
      size={11}
      weight="bold"
      class={['flex-none text-muted transition-transform duration-150', open && 'rotate-90']}
    />
  </button>

  {#if open}
    <div class="border-t border-[color-mix(in_srgb,var(--color-ink)_8%,transparent)] pt-[.5rem]">
      <div class="px-[.6rem]">
        <SegmentedControl
          label="Background for"
          fill
          value={scope}
          options={[
            { value: 'all', label: 'All rigs', class: 'whitespace-nowrap' },
            {
              value: 'rig',
              label: activeRig ? 'This rig' : 'This rack',
              class: 'whitespace-nowrap',
            },
          ]}
          onSelect={(value) => {
            scopeTouched = true;
            scope = value;
          }}
        />
      </div>
      <p
        class="px-[.6rem] pt-[.3rem] text-[.7rem] leading-[1.35] text-[color-mix(in_srgb,var(--color-ink)_45%,transparent)]"
      >
        {#if scope === 'all'}
          Behind every rig that has no background of its own.
        {:else if activeRig}
          Saved with “{activeRig.name}”.
        {:else}
          Saved with the rack, and with it when you save it as a rig.
        {/if}
      </p>

      <!-- One kind of background at a time: three grids one under another made
           a card longer than the panel. -->
      <div class="px-[.6rem] pt-[.7rem] pb-[.5rem]">
        <SegmentedControl
          label="Kind of background"
          fill
          value={tab}
          options={[
            { value: 'live', label: 'Live' },
            { value: 'pictures', label: 'Pictures' },
            { value: 'own', label: 'Yours', ariaLabel: 'Your images' },
          ]}
          onSelect={(value) => (tab = value)}
        />
      </div>
      {#if tab === 'live'}
        <p
          class="px-[.6rem] pb-[.45rem] text-[.7rem] leading-[1.35] text-[color-mix(in_srgb,var(--color-ink)_45%,transparent)]"
        >
          Moves with what you play. Rests in standby.
        </p>
      {/if}
      <div class={gridClass}>
        {#if scope === 'rig'}
          {@render tile(undefined, 'Same as all rigs', null)}
        {/if}
        {@render tile('none', 'None', null)}
        {#if tab === 'pictures'}
          {#each BUILTIN_BACKGROUNDS as background (background.id)}
            {@render tile(background.id, background.name, builtinPreviewUrl(background, base))}
          {/each}
        {:else if tab === 'live'}
          {#each LIVE_BACKGROUNDS as background (background.id)}
            {@render tile(background.id, background.name, livePreviewUrl(background, base))}
          {/each}
        {:else}
          {#each customs as image (image.id)}
            <div class="group relative">
              {@render tile(`custom:${image.id}`, 'Your image', image.preview)}
              {#if confirmingRemove === image.id}
                <div
                  class="absolute inset-0 flex flex-col justify-center gap-[.3rem] rounded-[.3rem] bg-[color-mix(in_srgb,var(--color-space)_90%,transparent)] px-[.4rem] text-[.65rem]"
                >
                  <!-- Stacked and full width: a third of the card is too narrow
                     for a question and two buttons side by side. -->
                  <button
                    type="button"
                    class="w-full rounded-[.2rem] bg-danger py-[.15rem] font-medium text-white hover:brightness-110"
                    onclick={() => removeImage(image.id)}>Remove</button
                  >
                  <button
                    type="button"
                    class="w-full rounded-[.2rem] py-[.15rem] text-muted ring-1 ring-[color-mix(in_srgb,var(--color-ink)_18%,transparent)] hover:text-ink"
                    onclick={() => (confirmingRemove = null)}>Keep</button
                  >
                </div>
              {:else}
                <button
                  type="button"
                  class="absolute top-[.2rem] right-[.2rem] flex size-[1.1rem] items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-space)_75%,transparent)] text-muted opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
                  aria-label="Remove this image"
                  onclick={() => (confirmingRemove = image.id)}
                >
                  <XIcon size={10} weight="bold" />
                </button>
              {/if}
            </div>
          {/each}
          <!-- Built like a picture tile — a preview-sized area and a caption
             under it — so it lines up with the tiles beside it. -->
          <button
            type="button"
            class="group block w-full rounded-[.3rem] border border-dashed border-[color-mix(in_srgb,var(--color-ink)_22%,transparent)] text-left text-muted outline-none hover:border-[color-mix(in_srgb,var(--color-ink)_45%,transparent)] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
            title="Choose an image of your own"
            onclick={chooseImage}
          >
            <span class="flex aspect-video w-full items-center justify-center">
              <span
                class="flex size-[1.6rem] items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-ink)_7%,transparent)] group-hover:bg-[color-mix(in_srgb,var(--color-ink)_12%,transparent)]"
              >
                <PlusIcon size={13} weight="bold" />
              </span>
            </span>
            <span class={captionClass}>Add image…</span>
          </button>
        {/if}
      </div>
      {#if error}
        <p class="px-[.6rem] pt-[.3rem] text-[.7rem] leading-[1.35] text-danger">{error}</p>
      {/if}

      <!-- The look over whatever is chosen, for every rig, in three groups:
           how much of it shows, its colour, and how it moves with the music.
           Reset puts the first two back; Pulse has its own. -->
      <div class={['mt-[.8rem]', groupClass]}>
        <div class="flex items-center justify-between px-[.6rem] pb-[.2rem]">
          <span class={headingClass}>Adjust</span>
          <button type="button" class={resetClass} disabled={!adjusted} onclick={resetLook}
            >Reset</button
          >
        </div>
        <label class={rowClass}>
          <span>Dim</span>
          <input
            type="range"
            class="w-full accent-accent"
            min="0"
            max={MAX_BACKGROUND_DIM}
            step="0.05"
            aria-valuetext={`${Math.round(dim * 100)}%`}
            value={dim}
            oninput={(e) => setSlider('rackBackgroundDim', Number(e.currentTarget.value), false)}
            onchange={(e) => setSlider('rackBackgroundDim', Number(e.currentTarget.value), true)}
          />
          <span class={valueClass}>{Math.round(dim * 100)}%</span>
        </label>
        <label class={rowClass}>
          <span>Blur</span>
          <input
            type="range"
            class="w-full accent-accent"
            min="0"
            max={MAX_BACKGROUND_BLUR}
            step="1"
            aria-valuetext={blur === 0 ? 'Off' : `${blur} pixels`}
            value={blur}
            oninput={(e) => setSlider('rackBackgroundBlur', Number(e.currentTarget.value), false)}
            onchange={(e) => setSlider('rackBackgroundBlur', Number(e.currentTarget.value), true)}
          />
          <span class={valueClass}>{blur === 0 ? 'Off' : `${blur}px`}</span>
        </label>
      </div>
      <div class={groupClass}>
        <div class="px-[.6rem] pb-[.2rem]">
          <span class={headingClass}>Colour</span>
        </div>
        <!-- Colorize is its hue and a switch on one row: the hue only means
             something while it is on, so it dims rather than disappearing. -->
        <div class={rowClass}>
          <span>Colorize</span>
          <input
            type="range"
            class={['hue-slider w-full', !appSettings.rackBackgroundColorize && 'opacity-35']}
            min="0"
            max="359"
            step="1"
            aria-label="Colorize hue"
            aria-valuetext={`${hue} degrees`}
            value={hue}
            disabled={!appSettings.rackBackgroundColorize}
            oninput={(e) => setSlider('rackBackgroundHue', Number(e.currentTarget.value), false)}
            onchange={(e) => setSlider('rackBackgroundHue', Number(e.currentTarget.value), true)}
          />
          <span class="flex justify-end">
            <button
              type="button"
              role="switch"
              class="flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-checked={appSettings.rackBackgroundColorize}
              aria-label="Colorize"
              onclick={() =>
                onSetAppSettings({ rackBackgroundColorize: !appSettings.rackBackgroundColorize })}
              ><span class={menu.switch} aria-hidden="true"></span></button
            >
          </span>
        </div>
        <div class={rowClass}>
          <span>Filter</span>
          <Select
            options={filterOptions}
            value={appSettings.rackBackgroundFilter}
            filterable={false}
            size="sm"
            variant="plain"
            class="h-[1.65rem] w-full"
            aria-label="Background filter"
            onSelect={(value) =>
              onSetAppSettings({ rackBackgroundFilter: normalizeBackgroundFilter(value) })}
          />
          <!-- Stepping through, as beside a module's capture: the quickest
               way to compare filters is to flick from one to the next. -->
          <span class="flex justify-end">
            <IconButton
              label="Previous filter"
              disabled={filterIndex <= 0}
              onclick={() => stepFilter(-1)}
            >
              <CaretLeftIcon size={12} weight="bold" aria-hidden="true" />
            </IconButton>
            <IconButton
              label="Next filter"
              disabled={filterIndex >= BACKGROUND_FILTERS.length - 1}
              onclick={() => stepFilter(1)}
            >
              <CaretRightIcon size={12} weight="bold" aria-hidden="true" />
            </IconButton>
          </span>
        </div>
      </div>
      <div class={groupClass}>
        <div class="flex items-center justify-between px-[.6rem] pb-[.2rem]">
          <span class={headingClass}>Pulse</span>
          <span class="flex items-center gap-[.4rem]">
            <button type="button" class={resetClass} disabled={!pulseAdjusted} onclick={resetPulse}
              >Reset</button
            >
            <button
              type="button"
              role="switch"
              class="flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-checked={appSettings.rackBackgroundPulse}
              aria-label="Pulse with the music"
              onclick={() =>
                onSetAppSettings({ rackBackgroundPulse: !appSettings.rackBackgroundPulse })}
              ><span class={menu.switch} aria-hidden="true"></span></button
            >
          </span>
        </div>
        <!-- Always here, so it can be found: over a live effect, which
             already moves with the music, it is greyed with a line saying so. -->
        {#if !pictureInForce}
          <p class="px-[.6rem] pb-[.2rem] text-[.7rem] leading-[1.35] text-muted">
            Brightens a picture as you play. Live effects move by themselves.
          </p>
        {/if}
        {#if appSettings.rackBackgroundPulse}
          <fieldset
            class={['m-0 min-w-0 border-0 p-0', !pictureInForce && 'opacity-40']}
            disabled={!pictureInForce}
          >
            <label class={rowClass}>
              <span>Depth</span>
              <input
                type="range"
                class="w-full accent-accent"
                min={PULSE_DEPTH.min}
                max={PULSE_DEPTH.max}
                step={PULSE_DEPTH.step}
                aria-valuetext={`${Math.round(pulseDepth * 100)}%`}
                value={pulseDepth}
                oninput={(e) =>
                  setSlider('rackBackgroundPulseDepth', Number(e.currentTarget.value), false)}
                onchange={(e) =>
                  setSlider('rackBackgroundPulseDepth', Number(e.currentTarget.value), true)}
              />
              <span class={valueClass}>{Math.round(pulseDepth * 100)}%</span>
            </label>
            <label class={rowClass}>
              <span>Decay</span>
              <input
                type="range"
                class="w-full accent-accent"
                min={PULSE_DECAY_MS.min}
                max={PULSE_DECAY_MS.max}
                step={PULSE_DECAY_MS.step}
                aria-valuetext={`${pulseDecay} milliseconds`}
                value={pulseDecay}
                oninput={(e) =>
                  setSlider('rackBackgroundPulseDecay', Number(e.currentTarget.value), false)}
                onchange={(e) =>
                  setSlider('rackBackgroundPulseDecay', Number(e.currentTarget.value), true)}
              />
              <span class={valueClass}>{pulseDecay}ms</span>
            </label>
            <label class={rowClass}>
              <span>Sensitivity</span>
              <input
                type="range"
                class="w-full accent-accent"
                min={PULSE_SENSITIVITY.min}
                max={PULSE_SENSITIVITY.max}
                step={PULSE_SENSITIVITY.step}
                aria-valuetext={`${Math.round(pulseSensitivity * 100)}%`}
                value={pulseSensitivity}
                oninput={(e) =>
                  setSlider('rackBackgroundPulseSensitivity', Number(e.currentTarget.value), false)}
                onchange={(e) =>
                  setSlider('rackBackgroundPulseSensitivity', Number(e.currentTarget.value), true)}
              />
              <span class={valueClass}>{Math.round(pulseSensitivity * 100)}%</span>
            </label>
          </fieldset>
        {/if}
      </div>
    </div>
  {/if}
</Card>

<style>
  /* The light theme draws live effects light (the renderer turns their
     lightness over); their previews are dark stills, turned over the same way:
     inverted, and the hue turned back. */
  :global(:root[data-theme='light']) .live-preview {
    filter: invert(1) hue-rotate(180deg);
  }
  /* The hue slider's track is the colour wheel laid flat, so the thumb's
     position says which colour it picks. */
  .hue-slider {
    appearance: none;
    height: 0.45rem;
    border-radius: 999px;
    background: linear-gradient(
      to right,
      hsl(0 80% 50%),
      hsl(60 80% 50%),
      hsl(120 80% 50%),
      hsl(180 80% 50%),
      hsl(240 80% 50%),
      hsl(300 80% 50%),
      hsl(360 80% 50%)
    );
    outline: none;
  }
  .hue-slider:disabled {
    cursor: default;
  }
  .hue-slider:focus-visible {
    box-shadow: 0 0 0 2px var(--color-accent);
  }
  .hue-slider::-webkit-slider-thumb {
    appearance: none;
    width: 0.85rem;
    height: 0.85rem;
    border-radius: 50%;
    background: #fff;
    border: 2px solid rgb(0 0 0 / 0.35);
    cursor: pointer;
  }
  .hue-slider::-moz-range-thumb {
    width: 0.85rem;
    height: 0.85rem;
    border-radius: 50%;
    background: #fff;
    border: 2px solid rgb(0 0 0 / 0.35);
    cursor: pointer;
  }
</style>
