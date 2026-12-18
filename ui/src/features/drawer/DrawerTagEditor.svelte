<script lang="ts">
  import { PlusIcon, StarIcon, XIcon } from 'phosphor-svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import { onEnterEscape } from '../../lib/components/textInputBehaviors';
  import TextField from '../../lib/components/TextField.svelte';

  /**
   * The strip along the bottom of the drawer while a card is selected: that
   * card's tags, each removable, the tags in use elsewhere to add with one
   * click, and a field for a new one (Enter adds it). Favourites leads both
   * lists, as it leads the chips. A strip rather than a popover on the card,
   * so the card stays in view and the next card can be picked while it is
   * open — tagging a dozen patches is a dozen clicks, not a dozen dialogs.
   */
  interface Props {
    /** What the selected card is called. */
    name: string;
    tags: readonly string[];
    favorite: boolean;
    /** Tags in use that this card does not carry yet. */
    suggestions: readonly string[];
    onAdd: (tag: string) => void;
    onRemove: (tag: string) => void;
    onToggleFavorite: () => void;
    onClose: () => void;
  }

  let { name, tags, favorite, suggestions, onAdd, onRemove, onToggleFavorite, onClose }: Props =
    $props();

  let draft = $state('');

  const chip =
    'flex h-6 flex-none items-center gap-1 rounded-full border px-2 text-[length:var(--drawer-font-label)] whitespace-nowrap';

  function addDraft() {
    if (draft.trim()) onAdd(draft);
    draft = '';
  }
</script>

<div
  class="flex flex-none items-center gap-2 border-t border-[var(--edge-hair)] bg-[var(--color-chrome-solid)] px-3 py-2"
  role="group"
  aria-label="Tags for {name}"
>
  <span class="max-w-40 flex-none truncate text-[length:var(--drawer-font-title)] font-semibold"
    >{name}</span
  >
  <div class="chip-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
    {#if favorite}
      <span class={[chip, 'border-hot bg-hot/20 pr-0.5 text-ink']}>
        <StarIcon size={11} weight="fill" class="text-hot" aria-hidden="true" />
        Favourite
        <button
          type="button"
          class="flex size-5 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-ink/10 hover:text-ink"
          onclick={onToggleFavorite}
          aria-label="Remove {name} from Favourites"
        >
          <XIcon size={11} weight="bold" />
        </button>
      </span>
    {/if}
    {#each tags as tag (tag)}
      <span class={[chip, 'border-accent/70 bg-accent/10 pr-0.5 text-ink']}>
        {tag}
        <button
          type="button"
          class="flex size-5 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-ink/10 hover:text-ink"
          onclick={() => onRemove(tag)}
          aria-label="Remove tag {tag} from {name}"
        >
          <XIcon size={11} weight="bold" />
        </button>
      </span>
    {/each}

    <TextField
      size="sm"
      class="w-32 flex-none"
      placeholder="New tag…"
      aria-label="New tag for {name}"
      maxlength={40}
      bind:value={draft}
      onkeydown={onEnterEscape(addDraft, () => (draft ? (draft = '') : onClose()))}
    />

    {#if !favorite || suggestions.length > 0}
      <span class="flex-none pl-1 text-[length:var(--drawer-font-label)] text-muted">Add</span>
    {/if}
    {#if !favorite}
      <button
        type="button"
        class={[chip, 'cursor-pointer border-dashed border-hot/50 text-ink/80 hover:border-hot']}
        onclick={onToggleFavorite}
      >
        <StarIcon size={11} class="text-hot" aria-hidden="true" />
        Favourite
      </button>
    {/if}
    {#each suggestions as tag (tag)}
      <button
        type="button"
        class={[
          chip,
          'cursor-pointer border-dashed border-ink/30 text-ink/80 hover:border-accent/70',
        ]}
        onclick={() => onAdd(tag)}
      >
        <PlusIcon size={10} weight="bold" aria-hidden="true" />
        {tag}
      </button>
    {/each}
  </div>
  <button
    type="button"
    class="flex-none cursor-pointer rounded-md bg-accent px-2.5 py-1 text-[length:var(--drawer-font-label)] font-semibold text-accent-ink"
    onclick={onClose}
    {@attach tooltip('Done tagging')}
  >
    Done
  </button>
</div>

<style>
  .chip-scroll {
    scrollbar-width: none;
  }
  .chip-scroll::-webkit-scrollbar {
    display: none;
  }
</style>
