import { describe, expect, it } from 'vitest';

/**
 * No backdrop blur on anything that stays on screen. A backdrop filter is run
 * again whenever anything under or inside it repaints, and the status bar
 * repaints at 15 to 60 Hz for its meters and tuner: its 40px blur alone kept a
 * software compositor (no GPU help, as on weak machines and in WebKitGTK's
 * fallback) busy for 930 ms of every second with the app idle. The bars, the
 * cards and the drawer had one each, behind surfaces opaque enough that the
 * blur was all but invisible. Transient surfaces (popovers, dialogs, drag
 * shades) may keep theirs; they are on screen only while in use.
 */
const ALWAYS_ON = import.meta.glob<string>(
  [
    '/src/features/status/StatusBar.svelte',
    '/src/features/rack/TopToolbar.svelte',
    '/src/features/sidebar/ToolSidebar.svelte',
    '/src/features/module/ModuleCard.svelte',
    '/src/features/drawer/ModuleDrawer.svelte',
  ],
  { query: '?raw', import: 'default', eager: true },
);

const BLUR = /backdrop-blur|backdrop-filter\s*:\s*(?!none)/;
const COMMENT = /^\s*(\/\/|\*|\/\*|<!--)/;

describe('always-on surfaces', () => {
  it('lists the files it guards', () => {
    expect(Object.keys(ALWAYS_ON)).toHaveLength(5);
  });

  it('carry no backdrop blur', () => {
    const found = Object.entries(ALWAYS_ON).flatMap(([file, source]) =>
      source
        .split('\n')
        .flatMap((line, i) => (BLUR.test(line) && !COMMENT.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(found).toEqual([]);
  });
});
