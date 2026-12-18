<script lang="ts">
  import type { ClassValue } from 'svelte/elements';
  import { CheckIcon } from 'phosphor-svelte';
  import IconButton from './IconButton.svelte';
  import TextField from './TextField.svelte';
  import { selectOnMount, onEnterEscape } from './textInputBehaviors';

  /**
   * The one inline-rename input: mounts focused with its text selected,
   * commits on Enter, blur or the check button beside it, cancels on Escape
   * (claiming the key so a
   * surrounding Popover stays open). The host decides what "commit" means —
   * including whether an empty value is a reset or a no-op — and unmounts
   * this component afterwards; commit/cancel fire at most once between them,
   * so the blur that follows an Escape can't double-report.
   */
  interface Props {
    /** Initial text; the component owns the working copy while editing. */
    value: string;
    placeholder?: string;
    ariaLabel: string;
    /** Only what the host's layout needs — width, margins. The rename skin
        itself is TextField's, so the three call sites can no longer drift into
        three different-looking rename boxes. */
    class?: ClassValue;
    /** Reading size: `md` for a card title, `sm` inside a dense menu row. */
    size?: 'sm' | 'md';
    /** Called with the raw (untrimmed) text on Enter, blur or the check button. */
    onCommit: (value: string) => void;
    onCancel: () => void;
  }

  let {
    value,
    placeholder,
    ariaLabel,
    class: cls,
    size = 'md',
    onCommit,
    onCancel,
  }: Props = $props();

  // The prop only seeds the working copy — the host unmounts and remounts
  // this component per edit, so it never needs to track a changing `value`.
  // svelte-ignore state_referenced_locally
  let current = $state(value);
  let settled = false;

  function commit() {
    if (settled) return;
    settled = true;
    onCommit(current);
  }

  function cancel() {
    if (settled) return;
    settled = true;
    onCancel();
  }
</script>

<TextField
  {@attach selectOnMount}
  bind:value={current}
  {placeholder}
  {size}
  emphasis="editing"
  aria-label={ariaLabel}
  class={cls}
  onblur={commit}
  onkeydown={onEnterEscape(commit, cancel)}
/>
<!-- The check button says what Enter says, for whoever has the mouse in hand
     (issue #107): a field with nothing beside it gives no hint that it is
     waiting to be confirmed. A sibling of the input, not a wrapper around it,
     so it joins the host's own flex row and the host's `class` keeps sizing
     the input exactly as before. It stretches to the row's height rather than
     setting one, so no row grows for it. Pressing it must not take focus: the
     blur would commit first and unmount the button before its click arrived.
     Out of the tab order, like TextField's clear button — Tab already commits
     by blurring. -->
<IconButton
  label="Save name"
  tone="accent"
  tabindex={-1}
  class="h-auto min-h-5 self-stretch text-accent"
  onmousedown={(e) => e.preventDefault()}
  onclick={commit}
>
  <CheckIcon size={13} weight="bold" />
</IconButton>
