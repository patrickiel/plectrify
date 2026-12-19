<script lang="ts">
  import { tooltip } from '../../lib/components/tooltip.svelte';

  interface Props {
    label: string;
    onRename?: (label: string) => void;
  }

  let { label, onRename }: Props = $props();

  /** The longest word, in characters: what the label's size is fitted to. */
  const longestWord = $derived(Math.max(1, ...label.split(/\s+/).map((w) => w.length)));

  let editing = $state(false);
  let draft = $state('');

  function start() {
    if (!onRename) return;
    draft = label;
    editing = true;
  }

  function commit() {
    if (!editing) return;
    editing = false;
    if (draft !== label) onRename?.(draft);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault(); // commit instead of inserting a newline
      commit();
    } else if (e.key === 'Escape') {
      editing = false; // discard
    }
  }
</script>

<!-- The label may use half the gap on either side of its control cell
     (`-mx-1`, 0.5rem wider), carries no side padding and 0.4px tracking, and
     wraps only between words — breaking a word only when it is longer than
     that whole line. With 1px tracking, padding and `overflow-wrap: anywhere`,
     "THRESHOLD" and "PRESENCE" broke mid-word ("THRESHO / LD") on every card
     that had one (#102). That fitted a word up to "RESONANCE" in the cell the
     classic theme draws, but not in a narrower one, where "THRESHOLD" broke
     again. So the size also shrinks, below its usual .65rem and only as far
     as it must, until the longest word fits the line: the wrapper is a size
     container, and a bold uppercase character is taken as 0.78em wide with
     its tracking. Breaking inside a word stays only as the last resort. -->
{#if editing}
  <!-- Focus + select the text as soon as the input mounts. -->
  <textarea
    {@attach (el) => el.select()}
    class="-mx-1 block field-sizing-content w-[calc(100%+0.5rem)] resize-none overflow-hidden rounded-sm border border-accent bg-[color-mix(in_srgb,var(--color-void)_90%,transparent)] px-0 py-px text-center font-[inherit] text-[.65rem] leading-[1.4] font-bold tracking-[0.4px] [overflow-wrap:break-word] text-ink uppercase shadow-[0_0_8px_color-mix(in_srgb,var(--color-accent)_calc(30%*var(--glow-k)),transparent)] outline-none [html[data-theme='light']_&]:bg-menu"
    rows="1"
    value={draft}
    oninput={(e) => (draft = e.currentTarget.value)}
    onblur={commit}
    onkeydown={onKey}
    aria-label="Rename {label}"></textarea>
{:else}
  <span class="[container-type:inline-size] -mx-1 block w-[calc(100%+0.5rem)]">
    <button
      type="button"
      style:--longest-word={longestWord}
      class={[
        'line-clamp-3 w-full cursor-default overflow-hidden border border-transparent bg-transparent px-0 py-px font-[inherit] text-[length:min(.65rem,calc(100cqi/(var(--longest-word)*0.78)))] leading-[1.4] font-bold tracking-[0.4px] [overflow-wrap:break-word] text-muted uppercase',
        onRename && 'cursor-text transition-colors duration-200 hover:text-accent',
      ]}
      onclick={start}
      disabled={!onRename}
      {@attach tooltip(onRename ? 'Click to rename' : undefined)}
    >
      {label}
    </button>
  </span>
{/if}
