<script lang="ts">
  import type { Attachment } from 'svelte/attachments';
  import type {
    BackgroundFilter,
    ResolvedBackground,
    SpectrumFrame,
  } from '../../../lib/engine/rackBackground';
  import { BackgroundRenderer, type RendererSource } from './backgroundRenderer';

  /**
   * What sits behind the rack workspace (issue #92): a picture, a live effect
   * that reacts to the output, or nothing — then the retro filter's scanlines
   * and a dim layer in the page colour, so cards, routes and labels stay
   * readable. Fixed to the workspace: it does not pan or zoom with the rack.
   *
   * A picture with no filter is plain CSS and costs nothing after it decodes.
   * Everything else goes through BackgroundRenderer (one small WebGL canvas);
   * a picture it cannot upload — another origin, in the dev loop — falls back
   * to CSS, unfiltered.
   */
  interface Props {
    background: ResolvedBackground;
    /** 0..0.9: how far the dim layer covers the background. */
    dim: number;
    filter: BackgroundFilter;
    /** Standby: a still frame, and the spectrum disarmed. */
    paused: boolean;
    watchSpectrum: (watching: boolean) => void;
    subscribeSpectrum: (listener: (frame: SpectrumFrame) => void) => () => void;
  }

  let { background, dim, filter, paused, watchSpectrum, subscribeSpectrum }: Props = $props();

  /** The picture WebGL could not draw, so CSS draws it instead. */
  let failedImage = $state<string | null>(null);
  /** No WebGL at all in this web view: live effects draw nothing. */
  let unavailable = $state(false);

  const imageSrc = $derived(background.kind === 'image' ? background.src : null);
  const viaCss = $derived(
    imageSrc !== null && (filter === 'none' || unavailable || failedImage === imageSrc),
  );
  const viaCanvas = $derived(background.kind !== 'none' && !viaCss && !unavailable);
  /** A string, so a list push that rebuilds an equal background object does
      not reload the picture. */
  const sourceKey = $derived(
    background.kind === 'live'
      ? `live:${background.effect}`
      : background.kind === 'image'
        ? `image:${background.src}`
        : '',
  );
  const live = $derived(background.kind === 'live' && viaCanvas && !paused);

  function sourceFor(key: string): RendererSource | null {
    if (key.startsWith('live:') && background.kind === 'live') {
      return { kind: 'live', effect: background.effect };
    }
    if (key.startsWith('image:')) return { kind: 'image', src: key.slice('image:'.length) };
    return null;
  }

  const draw: Attachment<HTMLCanvasElement> = (canvas) => {
    const renderer = BackgroundRenderer.create(canvas);
    if (!renderer) {
      unavailable = true;
      return;
    }
    renderer.onImageFailed = () => {
      failedImage = imageSrc;
    };
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.contentRect;
      renderer.resize(box.width, box.height, window.devicePixelRatio || 1);
    });
    observer.observe(canvas);

    // Effect: the renderer lives outside Svelte; this hands it the chosen
    // source, filter and pause state whenever they change.
    $effect(() => {
      const source = sourceFor(sourceKey);
      if (source) renderer.setSource(source);
    });
    // Effect: as above, for the filter and standby.
    $effect(() => {
      renderer.setFilter(filter);
      renderer.setPaused(paused);
    });
    // Effect: arms the engine's spectrum only while a live effect is drawing
    // and the rig is awake — disarmed, the audio thread does no work for it.
    $effect(() => {
      if (!live) return;
      const unsubscribe = subscribeSpectrum((frame) => renderer.pushSpectrum(frame));
      watchSpectrum(true);
      return () => {
        unsubscribe();
        watchSpectrum(false);
      };
    });

    return () => {
      observer.disconnect();
      renderer.destroy();
    };
  };
</script>

{#if background.kind !== 'none'}
  <div class="pointer-events-none absolute inset-0 -z-1 overflow-hidden" aria-hidden="true">
    {#if viaCss && imageSrc}
      <div
        class="absolute inset-0 bg-cover bg-center"
        style:background-image="url('{imageSrc}')"
      ></div>
    {:else if viaCanvas}
      <canvas class="absolute inset-0 size-full" {@attach draw}></canvas>
    {/if}
    {#if filter !== 'none' && filter !== 'pixel'}
      <div class={['absolute inset-0', `scanlines-${filter}`]}></div>
    {/if}
    <div class="absolute inset-0 bg-space" style:opacity={dim}></div>
  </div>
{/if}

<style>
  /* Scanlines need the screen's resolution, which the filter pass does not
     have — so they are a static layer here, painted once and composited. */
  .scanlines-crt {
    background:
      repeating-linear-gradient(to bottom, rgb(0 0 0 / 0.32) 0 1px, transparent 1px 3px),
      repeating-linear-gradient(
        to right,
        rgb(255 0 60 / 0.035) 0 1px,
        rgb(0 255 120 / 0.035) 1px 2px,
        rgb(0 120 255 / 0.035) 2px 3px
      );
  }
  .scanlines-green,
  .scanlines-amber {
    background: repeating-linear-gradient(to bottom, rgb(0 0 0 / 0.38) 0 1px, transparent 1px 3px);
  }
  .scanlines-vhs {
    background: repeating-linear-gradient(to bottom, rgb(0 0 0 / 0.14) 0 1px, transparent 1px 2px);
  }
</style>
