<script lang="ts">
  import { CheckIcon, PlusIcon, StarIcon, TagIcon } from 'phosphor-svelte';
  import Popover from '../../lib/components/Popover.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import { MAX_TAG_LENGTH } from '../../lib/engine/drawerTags';
  import { tagMenuRows, type TagMenuRow } from './tagMenu';

  /**
   * A card's tags, in a small menu on the card itself: a field that finds or
   * creates a tag, and every tag in use as a row to tick, with Favourites
   * first. Opened by the card's tag button, or by a click on the card (which
   * presses that button, so the menu always hangs off the same place).
   *
   * It stays open while ticking, so a card takes as many tags as it needs in
   * one visit, and it is keyboard-first: type, arrows, Enter; Escape clears
   * the field, then closes. Typing a name no tag has offers to create it.
   */
  interface Props {
    /** What the card is called, for the menu's heading and labels. */
    name: string;
    /** The tags this card carries. */
    tags: readonly string[];
    favorite: boolean;
    /** Every tag in use, in the order the chips offer them. */
    allTags: readonly string[];
    /** How many cards carry each tag. */
    counts: ReadonlyMap<string, number>;
    onAdd: (tag: string) => void;
    onRemove: (tag: string) => void;
    onToggleFavorite: () => void;
    /** Classes for the trigger button, which the card places. */
    class?: string;
  }

  let {
    name,
    tags,
    favorite,
    allTags,
    counts,
    onAdd,
    onRemove,
    onToggleFavorite,
    class: triggerClass = '',
  }: Props = $props();

  const uid = $props.id();

  let open = $state(false);
  let query = $state('');
  let active = $state(0);

  const rows = $derived(tagMenuRows({ query, allTags, carried: tags, favorite, counts }));
  /** The highlighted row, kept in range as the list narrows. */
  const current = $derived(Math.min(active, rows.length - 1));

  function reset() {
    query = '';
    active = 0;
  }

  function pick(row: TagMenuRow) {
    if (row.kind === 'favourite') onToggleFavorite();
    else if (row.kind === 'create') {
      onAdd(row.tag);
      reset();
    } else if (row.on) onRemove(row.tag);
    else onAdd(row.tag);
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      active = (current + step + rows.length) % rows.length;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const row = rows[current];
      if (row) pick(row);
    } else if (e.key === 'Escape' && query) {
      // Claimed, so the popover stays: the first Escape clears the field.
      e.preventDefault();
      reset();
    }
  }

  const rowId = (i: number) => `${uid}-row-${i}`;

  /** Focus the field as the menu opens. A frame late: the popover moves its
      panel into the page after its contents mount, and a field that is not
      in the document yet cannot take focus. */
  function focusOnOpen(el: HTMLInputElement) {
    const frame = requestAnimationFrame(() => el.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }
</script>

<Popover
  bind:open
  maxHeight={380}
  gap={6}
  preferUp
  panelClass="w-60"
  ariaHasPopup="dialog"
  onOpen={reset}
>
  {#snippet trigger(props, isOpen)}
    <button
      {...props}
      class={[triggerClass, isOpen && 'bg-ink/10 text-accent']}
      data-tag-menu
      aria-label="Tags for {name}"
      {@attach tooltip('Tags')}
    >
      <TagIcon size={14} weight={tags.length > 0 ? 'fill' : 'regular'} />
    </button>
  {/snippet}

  <div class="border-b border-ink/10 px-2.5 pt-2 pb-2">
    <div class="mb-1.5 truncate text-[.72rem] text-muted">Tags for {name}</div>
    <input
      class="text-input w-full rounded-md px-2 py-1 text-[.82rem]"
      placeholder={allTags.length ? 'Find or create a tag…' : 'Name your first tag…'}
      maxlength={MAX_TAG_LENGTH}
      role="combobox"
      aria-expanded="true"
      aria-controls="{uid}-list"
      aria-activedescendant={rows.length ? rowId(current) : undefined}
      aria-label="Find or create a tag for {name}"
      bind:value={() => query, (v) => ((query = v), (active = 0))}
      onkeydown={keydown}
      {@attach focusOnOpen}
    />
  </div>

  <!-- The field is the keyboard's way through these rows (combobox); a click
       on one ticks it. -->
  <ul
    id="{uid}-list"
    class="min-h-0 flex-1 overflow-y-auto p-1"
    role="listbox"
    aria-multiselectable="true"
    aria-label="Tags"
  >
    {#each rows as row, i (row.kind === 'tag' ? `t:${row.tag}` : row.kind)}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id={rowId(i)}
        role="option"
        aria-selected={row.kind === 'create' ? false : row.on}
        class={[
          'flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-[.82rem]',
          i === current && 'bg-ink/8',
          row.kind === 'create' && 'text-accent',
        ]}
        onpointermove={() => (active = i)}
        onclick={() => pick(row)}
      >
        {#if row.kind === 'favourite'}
          <span
            class={[
              'flex size-4 flex-none items-center justify-center rounded border-[1.5px]',
              row.on ? 'border-hot bg-hot text-accent-ink' : 'border-hot/60',
            ]}
          >
            {#if row.on}<StarIcon size={10} weight="fill" />{/if}
          </span>
          Favourite
        {:else if row.kind === 'tag'}
          <span
            class={[
              'flex size-4 flex-none items-center justify-center rounded border-[1.5px]',
              row.on ? 'border-accent bg-accent text-accent-ink' : 'border-ink/40',
            ]}
          >
            {#if row.on}<CheckIcon size={10} weight="bold" />{/if}
          </span>
          <span class="min-w-0 flex-1 truncate">{row.tag}</span>
          <span class="flex-none text-[.72rem] text-muted tabular-nums">{row.count}</span>
        {:else}
          <PlusIcon size={14} weight="bold" class="flex-none" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">Create “{row.tag}”</span>
        {/if}
      </li>
      {#if row.kind === 'favourite' && rows.length > 1}
        <li class="mx-1 my-1 h-px bg-ink/10" role="none"></li>
      {/if}
    {/each}
  </ul>

  <div class="border-t border-ink/10 px-2.5 py-1.5 text-[.7rem] text-muted">
    ↑↓ move · Enter ticks · Esc closes
  </div>
</Popover>
