<script lang="ts">
  import { PlusIcon, XIcon } from 'phosphor-svelte';
  import { onDestroy, onMount } from 'svelte';
  import Card from '../../lib/components/Card.svelte';
  import CardRow from '../../lib/components/CardRow.svelte';
  import SegmentedControl from '../../lib/components/SegmentedControl.svelte';
  import Select from '../../lib/components/Select.svelte';
  import type { EngineBridge } from '../../lib/engine/EngineBridge';
  import type { AppSettings, Rig } from '../../lib/engine/types';
  import {
    BACKGROUND_FILTERS,
    BACKGROUND_FILTER_NAMES,
    BUILTIN_BACKGROUNDS,
    LIVE_BACKGROUNDS,
    MAX_BACKGROUND_DIM,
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
  const selected = $derived(scope === 'all' ? appSettings.rackBackground : rigBackground);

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

  // The dim is a slider, and every settings write rewrites settings.json, so
  // a drag is written at most five times a second and once more on release.
  let dimDraft = $state<number | null>(null);
  const dim = $derived(dimDraft ?? appSettings.rackBackgroundDim);
  let dimTimer: ReturnType<typeof setTimeout> | undefined;
  function setDim(value: number, final: boolean): void {
    dimDraft = value;
    if (final) {
      clearTimeout(dimTimer);
      dimTimer = undefined;
      onSetAppSettings({ rackBackgroundDim: value });
      dimDraft = null;
      return;
    }
    if (dimTimer !== undefined) return;
    dimTimer = setTimeout(() => {
      dimTimer = undefined;
      if (dimDraft !== null) onSetAppSettings({ rackBackgroundDim: dimDraft });
    }, 200);
  }
  onDestroy(() => clearTimeout(dimTimer));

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
    'block truncate px-[.3rem] py-[.15rem] text-[.65rem] leading-[1.3] text-[color-mix(in_srgb,var(--color-ink)_70%,transparent)]';
  const headingClass =
    'px-[.6rem] pt-[.45rem] pb-[.2rem] text-[.62rem] font-medium tracking-[.08em] text-muted uppercase';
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
        class="block aspect-video w-full object-cover"
      />
    {:else}
      <span
        class="flex aspect-video w-full items-center justify-center bg-space text-[.65rem] text-muted"
        >{choice === undefined ? 'All rigs' : 'None'}</span
      >
    {/if}
    <span class={captionClass}>{label}</span>
  </button>
{/snippet}

<Card>
  <p
    class="px-[.6rem] py-[.35rem] text-[.625rem] font-semibold tracking-[.14em] text-muted uppercase"
  >
    Background
  </p>
  <div class="px-[.6rem] pb-[.2rem]">
    <SegmentedControl
      label="Background for"
      fill
      value={scope}
      options={[
        { value: 'all', label: 'All rigs', class: 'whitespace-nowrap' },
        { value: 'rig', label: activeRig ? 'This rig' : 'This rack', class: 'whitespace-nowrap' },
      ]}
      onSelect={(value) => {
        scopeTouched = true;
        scope = value;
      }}
    />
  </div>
  <p
    class="px-[.6rem] pb-[.2rem] text-[.7rem] leading-[1.35] text-[color-mix(in_srgb,var(--color-ink)_45%,transparent)]"
  >
    {#if scope === 'all'}
      Behind every rig that has no background of its own.
    {:else if activeRig}
      Saved with “{activeRig.name}”.
    {:else}
      Saved with the rack, and with it when you save it as a rig.
    {/if}
  </p>

  <p class={headingClass}>Pictures</p>
  <div class="grid grid-cols-3 gap-[.35rem] px-[.6rem]">
    {#if scope === 'rig'}
      {@render tile(undefined, 'Same as all rigs', null)}
    {/if}
    {@render tile('none', 'None', null)}
    {#each BUILTIN_BACKGROUNDS as background (background.id)}
      {@render tile(background.id, background.name, builtinPreviewUrl(background, base))}
    {/each}
  </div>

  <p class={headingClass}>Live · reacts to what you play</p>
  <div class="grid grid-cols-3 gap-[.35rem] px-[.6rem]">
    {#each LIVE_BACKGROUNDS as background (background.id)}
      {@render tile(background.id, background.name, livePreviewUrl(background, base))}
    {/each}
  </div>

  <p class={headingClass}>Your images</p>
  <div class="grid grid-cols-3 gap-[.35rem] px-[.6rem]">
    {#each customs as image (image.id)}
      <div class="group relative">
        {@render tile(`custom:${image.id}`, 'Your image', image.preview)}
        {#if confirmingRemove === image.id}
          <div
            class="absolute inset-0 flex flex-col items-center justify-center gap-[.25rem] rounded-[.3rem] bg-[color-mix(in_srgb,var(--color-space)_88%,transparent)] text-[.65rem]"
          >
            <span>Remove?</span>
            <span class="flex gap-[.3rem]">
              <button
                type="button"
                class="rounded-[.2rem] bg-danger px-[.4rem] py-[.05rem] text-white"
                onclick={() => removeImage(image.id)}>Remove</button
              >
              <button
                type="button"
                class="rounded-[.2rem] px-[.4rem] py-[.05rem] text-muted hover:text-ink"
                onclick={() => (confirmingRemove = null)}>Keep</button
              >
            </span>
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
    <button
      type="button"
      class="flex aspect-video w-full flex-col items-center justify-center gap-[.15rem] rounded-[.3rem] border border-dashed border-[color-mix(in_srgb,var(--color-ink)_20%,transparent)] text-[.65rem] text-muted hover:border-[color-mix(in_srgb,var(--color-ink)_40%,transparent)] hover:text-ink"
      onclick={chooseImage}
    >
      <PlusIcon size={14} />
      Choose image…
    </button>
  </div>
  {#if error}
    <p class="px-[.6rem] pt-[.3rem] text-[.7rem] leading-[1.35] text-danger">{error}</p>
  {/if}

  <div class="pt-[.45rem]">
    <CardRow label="Dim" class="font-sans text-[.8rem] font-medium">
      <span class="flex items-center gap-[.5rem]">
        <input
          type="range"
          class="w-[7.5rem] accent-accent"
          min="0"
          max={MAX_BACKGROUND_DIM}
          step="0.05"
          aria-label="Dim the background"
          aria-valuetext={`${Math.round(dim * 100)}%`}
          value={dim}
          oninput={(e) => setDim(Number(e.currentTarget.value), false)}
          onchange={(e) => setDim(Number(e.currentTarget.value), true)}
        />
        <span class="w-[2.4rem] text-right font-mono text-[.7rem] text-muted"
          >{Math.round(dim * 100)}%</span
        >
      </span>
    </CardRow>
    <CardRow label="Filter" class="font-sans text-[.8rem] font-medium">
      <Select
        options={filterOptions}
        value={appSettings.rackBackgroundFilter}
        filterable={false}
        size="sm"
        variant="plain"
        class="h-[1.65rem] min-w-[7.5rem]"
        aria-label="Background filter"
        onSelect={(value) =>
          onSetAppSettings({ rackBackgroundFilter: normalizeBackgroundFilter(value) })}
      />
    </CardRow>
  </div>
</Card>
