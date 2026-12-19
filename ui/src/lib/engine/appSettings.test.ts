import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  MAX_RACK_ZOOM,
  MAX_UI_SCALE,
  MIN_RACK_ZOOM,
  MIN_UI_SCALE,
  normalizeAppSettings,
} from './appSettings';
import { uid } from './ids';

describe('normalizeAppSettings', () => {
  it('falls back to defaults for garbage input', () => {
    // The fields a stored object changes the default of — see their own
    // tests below — so they are set aside here.
    const settled = {
      ...DEFAULT_APP_SETTINGS,
      starterInstallAttempted: true,
      setupCompleted: true,
      themeStyle: 'classic',
    };
    expect(normalizeAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS);
    expect(normalizeAppSettings({})).toEqual(settled);
    expect(normalizeAppSettings({ rackZoom: 'abc' })).toEqual(settled);
    expect(normalizeAppSettings({ rackZoom: Infinity })).toEqual(settled);
  });

  it('treats a stored settings object as having had its first run', () => {
    // A settings.json that predates the field means the app has been used on
    // this machine, so the starter bundle is not owed. Only the absence of the
    // file altogether — where normalize is never reached and the defaults
    // stand — counts as a fresh installation.
    expect(normalizeAppSettings({}).starterInstallAttempted).toBe(true);
    expect(normalizeAppSettings({ starterInstallAttempted: false }).starterInstallAttempted).toBe(
      false,
    );
    expect(normalizeAppSettings(null).starterInstallAttempted).toBe(false);
    expect(normalizeAppSettings('nonsense').starterInstallAttempted).toBe(false);
    expect(DEFAULT_APP_SETTINGS.starterInstallAttempted).toBe(false);
  });

  it('reads the same way for the first-run setup wizard', () => {
    // Same reasoning, different consequence: walking somebody who has already
    // been playing here through "plug your guitar in" is an interruption, not
    // a welcome.
    expect(normalizeAppSettings({}).setupCompleted).toBe(true);
    expect(normalizeAppSettings({ setupCompleted: false }).setupCompleted).toBe(false);
    expect(normalizeAppSettings(null).setupCompleted).toBe(false);
    expect(DEFAULT_APP_SETTINGS.setupCompleted).toBe(false);
  });

  it('reads a settings object without the text-repair flag as still owed one', () => {
    // The opposite of the two above: the file that lacks the field is the one
    // an older build wrote, which is the one that may carry the damage.
    expect(normalizeAppSettings({}).storedTextRepaired).toBe(false);
    expect(normalizeAppSettings({ storedTextRepaired: 'yes' }).storedTextRepaired).toBe(false);
    expect(normalizeAppSettings({ storedTextRepaired: true }).storedTextRepaired).toBe(true);
  });

  it('hides the drawer’s tag row unless it was asked for', () => {
    expect(normalizeAppSettings({}).drawerTagRow).toBe(false);
    expect(normalizeAppSettings({ drawerTagRow: true }).drawerTagRow).toBe(true);
    expect(normalizeAppSettings({ drawerTagRow: 'yes' }).drawerTagRow).toBe(false);
  });

  it('orders favourites A–Z unless another order was chosen', () => {
    expect(normalizeAppSettings({}).favoritesSort).toBe('name');
    expect(normalizeAppSettings({ favoritesSort: 'custom' }).favoritesSort).toBe('custom');
    expect(normalizeAppSettings({ favoritesSort: 'random' }).favoritesSort).toBe('name');
    expect(
      normalizeAppSettings({ favoriteOrder: ['patch:a', 3, 'patch:a'] }).favoriteOrder,
    ).toEqual(['patch:a']);
  });

  it('clamps zoom into the supported range', () => {
    expect(normalizeAppSettings({ rackZoom: 0.01 }).rackZoom).toBe(MIN_RACK_ZOOM);
    expect(normalizeAppSettings({ rackZoom: 99 }).rackZoom).toBe(MAX_RACK_ZOOM);
  });

  it('rounds to the 0.05 step grid and accepts numeric strings', () => {
    expect(normalizeAppSettings({ rackZoom: 1.23 }).rackZoom).toBe(1.25);
    expect(normalizeAppSettings({ rackZoom: 1.25 }).rackZoom).toBe(1.25);
    expect(normalizeAppSettings({ rackZoom: '1.2' as unknown as number }).rackZoom).toBe(1.2);
  });

  it('clamps the interface scale into its own, narrower range', () => {
    expect(normalizeAppSettings({ uiScale: 0.1 }).uiScale).toBe(MIN_UI_SCALE);
    expect(normalizeAppSettings({ uiScale: 3 }).uiScale).toBe(MAX_UI_SCALE);
    expect(normalizeAppSettings({ uiScale: 1.23 }).uiScale).toBe(1.25);
    expect(normalizeAppSettings({ uiScale: 'big' }).uiScale).toBe(1);
    expect(normalizeAppSettings({}).uiScale).toBe(1);
  });

  it('keeps the selected rack mode and defaults malformed values to Perform', () => {
    expect(normalizeAppSettings({ editMode: true }).editMode).toBe(true);
    expect(normalizeAppSettings({ editMode: false }).editMode).toBe(false);
    expect(normalizeAppSettings({ editMode: 'edit' }).editMode).toBe(false);
    expect(normalizeAppSettings({}).editMode).toBe(false);
  });

  it('keeps the persisted rig selection and drops non-string values', () => {
    expect(normalizeAppSettings({ activeRigId: 'rig-7' }).activeRigId).toBe('rig-7');
    expect(normalizeAppSettings({ activeRigId: 42 }).activeRigId).toBe('');
    expect(normalizeAppSettings({}).activeRigId).toBe('');
  });

  it('keeps the open drawer bar, reading anything else as not chosen', () => {
    expect(normalizeAppSettings({ drawerOpenBar: 'plugins' }).drawerOpenBar).toBe('plugins');
    expect(normalizeAppSettings({ drawerOpenBar: 'favorites' }).drawerOpenBar).toBe('favorites');
    expect(normalizeAppSettings({ drawerOpenBar: 'none' }).drawerOpenBar).toBeNull();
    expect(normalizeAppSettings({ drawerOpenBar: 'tags' }).drawerOpenBar).toBeNull();
    expect(normalizeAppSettings({}).drawerOpenBar).toBeNull();
  });

  it('reads the open sections of the category accordion into the open bar', () => {
    const bar = (stored: Record<string, unknown>) => normalizeAppSettings(stored).drawerOpenBar;
    expect(bar({ drawerOpenSections: ['plugins', 'patches:Amps'] })).toBe('patches');
    expect(bar({ drawerOpenSections: ['plugins'] })).toBe('plugins');
    expect(bar({ drawerOpenSections: [] })).toBeNull();
    expect(bar({ drawerOpenSection: 'patches:TONE3000' })).toBe('patches');
    expect(bar({ drawerOpenSection: 'none' })).toBeNull();
    expect(bar({ drawerOpenSection: '' })).toBeNull();
    // A bar, once written, wins over the sections an older build left beside it.
    expect(bar({ drawerOpenBar: 'plugins', drawerOpenSections: ['patches:Amps'] })).toBe('plugins');
  });

  it('keeps tags and favourites, dropping junk', () => {
    const settings = normalizeAppSettings({
      patchTags: { a: ['Live', 'Live', 3], b: [] },
      pluginTags: 'nope',
      favoritePatches: ['a', 7, 'a'],
      favoritePlugins: ['vst3/Amp'],
    });
    expect(settings.patchTags).toEqual({ a: ['Live'], b: [] });
    expect(settings.pluginTags).toEqual({});
    expect(settings.favoritePatches).toEqual(['a']);
    expect(settings.favoritePlugins).toEqual(['vst3/Amp']);
  });

  it('keeps a known drawer plugin size and reads anything else as small', () => {
    expect(normalizeAppSettings({ drawerPluginSize: 'large' }).drawerPluginSize).toBe('large');
    expect(normalizeAppSettings({ drawerPluginSize: 'medium' }).drawerPluginSize).toBe('medium');
    expect(normalizeAppSettings({ drawerPluginSize: 'small' }).drawerPluginSize).toBe('small');
    expect(normalizeAppSettings({ drawerPluginSize: 'xlarge' }).drawerPluginSize).toBe('xlarge');
    expect(normalizeAppSettings({ drawerPluginSize: 'huge' }).drawerPluginSize).toBe('medium');
    expect(normalizeAppSettings({}).drawerPluginSize).toBe('medium');
  });

  it('defaults rack pictures to per module and admits only the three modes', () => {
    expect(normalizeAppSettings({}).rackPictures).toBe('perModule');
    expect(normalizeAppSettings({ rackPictures: 'showAll' }).rackPictures).toBe('showAll');
    expect(normalizeAppSettings({ rackPictures: 'hideAll' }).rackPictures).toBe('hideAll');
    expect(normalizeAppSettings({ rackPictures: 'hide' }).rackPictures).toBe('perModule');
    expect(normalizeAppSettings({ rackPictures: 'none' }).rackPictures).toBe('perModule');
  });

  it('keeps a dismissed update version and drops non-string values', () => {
    expect(normalizeAppSettings({ updateDismissedVersion: '0.2.0' }).updateDismissedVersion).toBe(
      '0.2.0',
    );
    expect(
      normalizeAppSettings({ updateDismissedVersion: 2 as unknown as string })
        .updateDismissedVersion,
    ).toBe('');
    expect(normalizeAppSettings({}).updateDismissedVersion).toBe('');
  });

  it('keeps well-formed per-rig scene entries and drops the rest', () => {
    expect(
      normalizeAppSettings({ lastSceneByRig: { 'rig-1': 'scene-2', 'rig-2': 7 } }).lastSceneByRig,
    ).toEqual({ 'rig-1': 'scene-2' });
    expect(normalizeAppSettings({ lastSceneByRig: ['scene-2'] }).lastSceneByRig).toEqual({});
    expect(normalizeAppSettings({}).lastSceneByRig).toEqual({});
  });

  it('falls back to the stock NAM layout when the TONE3000 template is missing or malformed', () => {
    expect(normalizeAppSettings({}).tone3000TemplateKnobs).toEqual(
      DEFAULT_APP_SETTINGS.tone3000TemplateKnobs,
    );
    expect(normalizeAppSettings({ tone3000TemplateKnobs: 'six' }).tone3000TemplateKnobs).toEqual(
      DEFAULT_APP_SETTINGS.tone3000TemplateKnobs,
    );
  });

  it('moves an untouched old two-row TONE3000 default on to the one-row default', () => {
    const old = [
      { paramIndex: 1, label: 'Input', pos: 1 },
      { paramIndex: 2, label: 'Threshold', pos: 3 },
      { paramIndex: 3, label: 'Bass', pos: 0 },
      { paramIndex: 4, label: 'Middle', pos: 2 },
      { paramIndex: 5, label: 'Treble', pos: 4 },
      { paramIndex: 6, label: 'Output', pos: 5 },
    ];
    expect(normalizeAppSettings({ tone3000TemplateKnobs: old }).tone3000TemplateKnobs).toEqual(
      DEFAULT_APP_SETTINGS.tone3000TemplateKnobs,
    );
    // Arranged by hand — one label changed — and so kept.
    const edited = old.map((k) => (k.paramIndex === 2 ? { ...k, label: 'Gate' } : k));
    expect(
      normalizeAppSettings({ tone3000TemplateKnobs: edited }).tone3000TemplateKnobs.map(
        (k) => k.label,
      ),
    ).toContain('Gate');
  });

  it('defaults the TONE3000 template to one row: input, tone stack, output', () => {
    const knobs = DEFAULT_APP_SETTINGS.tone3000TemplateKnobs;
    expect(knobs.map((k) => k.label)).toEqual(['Input', 'Bass', 'Middle', 'Treble', 'Output']);
    // Column-major on a two-row grid: even positions are the top row.
    expect(knobs.every((k) => (k.pos ?? 0) % 2 === 0)).toBe(true);
  });

  it('keeps an explicitly emptied TONE3000 template empty', () => {
    expect(normalizeAppSettings({ tone3000TemplateKnobs: [] }).tone3000TemplateKnobs).toEqual([]);
  });

  it('rebuilds TONE3000 template knobs field by field and drops unusable entries', () => {
    const knobs = normalizeAppSettings({
      tone3000TemplateKnobs: [
        { paramIndex: 3, label: 'Bass', pos: 0, midi: 'stray' },
        { paramIndex: 4, label: '', pos: 99 }, // label falls back, pos re-filled
        { paramIndex: -1, label: 'Bad' }, // dropped: no such parameter
        { paramIndex: 1.5, label: 'Bad too' }, // dropped: not an index
        'garbage',
      ],
    }).tone3000TemplateKnobs;
    expect(knobs).toEqual([
      { paramIndex: 3, label: 'Bass', pos: 0 },
      { paramIndex: 4, label: 'P4', pos: 1 },
    ]);
  });

  it('starts the TONE3000 template with no parameter values when none are stored', () => {
    expect(normalizeAppSettings({}).tone3000TemplateValues).toEqual([]);
    expect(normalizeAppSettings({ tone3000TemplateValues: 'loud' }).tone3000TemplateValues).toEqual(
      [],
    );
  });

  it('rebuilds TONE3000 template values, clamping them and dropping unusable entries', () => {
    const values = normalizeAppSettings({
      tone3000TemplateValues: [
        { paramIndex: 1, value: 0.25, stray: true },
        { paramIndex: 3, value: 1.7 }, // clamped
        { paramIndex: 1, value: 0.9 }, // dropped: already named
        { paramIndex: -2, value: 0.5 }, // dropped: no such parameter
        { paramIndex: 4, value: 'half' }, // dropped: not a value
        { paramIndex: 5, value: Number.NaN },
        null,
      ],
    }).tone3000TemplateValues;
    expect(values).toEqual([
      { paramIndex: 1, value: 0.25 },
      { paramIndex: 3, value: 1 },
    ]);
  });

  it('resolves duplicate TONE3000 template positions to free cells', () => {
    const knobs = normalizeAppSettings({
      tone3000TemplateKnobs: [
        { paramIndex: 1, label: 'A', pos: 2 },
        { paramIndex: 2, label: 'B', pos: 2 },
      ],
    }).tone3000TemplateKnobs;
    expect(knobs.map((k) => k.pos)).toEqual([2, 0]);
  });

  it('keeps a known TONE3000 architecture and falls back to A2 for anything else', () => {
    expect(normalizeAppSettings({}).tone3000Architecture).toBe('2');
    expect(normalizeAppSettings({ tone3000Architecture: '1' }).tone3000Architecture).toBe('1');
    expect(normalizeAppSettings({ tone3000Architecture: '2' }).tone3000Architecture).toBe('2');
    expect(normalizeAppSettings({ tone3000Architecture: 'custom' }).tone3000Architecture).toBe(
      'custom',
    );
    expect(normalizeAppSettings({ tone3000Architecture: '' }).tone3000Architecture).toBe('2');
    expect(normalizeAppSettings({ tone3000Architecture: 'legacy' }).tone3000Architecture).toBe('2');
    expect(normalizeAppSettings({ tone3000Architecture: 1 }).tone3000Architecture).toBe('2');
  });

  it('keeps a known theme style and reads anything else as classic', () => {
    expect(normalizeAppSettings({ themeStyle: 'modern' }).themeStyle).toBe('modern');
    expect(normalizeAppSettings({ themeStyle: 'classic' }).themeStyle).toBe('classic');
    expect(normalizeAppSettings({ themeStyle: 'flat' }).themeStyle).toBe('classic');
    // A settings file from before styles existed keeps the look it had.
    expect(normalizeAppSettings({ theme: 'light' }).themeStyle).toBe('classic');
    // A fresh installation starts modern.
    expect(DEFAULT_APP_SETTINGS.themeStyle).toBe('modern');
    expect(normalizeAppSettings(null).themeStyle).toBe('modern');
  });

  it('keeps a known theme and falls back to dark for anything else', () => {
    expect(normalizeAppSettings({ theme: 'light' }).theme).toBe('light');
    expect(normalizeAppSettings({ theme: 'dark' }).theme).toBe('dark');
    expect(normalizeAppSettings({ theme: 'sepia' }).theme).toBe('dark');
    expect(normalizeAppSettings({ theme: 7 }).theme).toBe('dark');
    expect(normalizeAppSettings({}).theme).toBe('dark');
  });

  it('keeps a known tuner readout and falls back to the needle for anything else', () => {
    expect(normalizeAppSettings({ tunerDisplay: 'strobe' }).tunerDisplay).toBe('strobe');
    expect(normalizeAppSettings({ tunerDisplay: 'needle' }).tunerDisplay).toBe('needle');
    // 'poly' was once offered; a stale settings file asking for it falls back.
    expect(normalizeAppSettings({ tunerDisplay: 'poly' }).tunerDisplay).toBe('needle');
    expect(normalizeAppSettings({ tunerDisplay: 'disc' }).tunerDisplay).toBe('needle');
    expect(normalizeAppSettings({ tunerDisplay: true }).tunerDisplay).toBe('needle');
    expect(normalizeAppSettings({}).tunerDisplay).toBe('needle');
  });

  it('keeps an offered strobe precision and falls back to x2 for anything else', () => {
    expect(normalizeAppSettings({ tunerStrobePrecision: 1 }).tunerStrobePrecision).toBe(1);
    expect(normalizeAppSettings({ tunerStrobePrecision: 4 }).tunerStrobePrecision).toBe(4);
    // 8 was once offered; a stale settings file asking for it falls back.
    expect(normalizeAppSettings({ tunerStrobePrecision: 8 }).tunerStrobePrecision).toBe(2);
    // 12 is a plausible-looking multiplier the display never offers.
    expect(normalizeAppSettings({ tunerStrobePrecision: 12 }).tunerStrobePrecision).toBe(2);
    expect(normalizeAppSettings({ tunerStrobePrecision: '4' }).tunerStrobePrecision).toBe(2);
    expect(normalizeAppSettings({}).tunerStrobePrecision).toBe(2);
  });

  it('keeps an offered needle precision and falls back to x2 for anything else', () => {
    expect(normalizeAppSettings({ tunerNeedlePrecision: 1 }).tunerNeedlePrecision).toBe(1);
    expect(normalizeAppSettings({ tunerNeedlePrecision: 4 }).tunerNeedlePrecision).toBe(4);
    // A plausible-looking magnification the scale never offers.
    expect(normalizeAppSettings({ tunerNeedlePrecision: 3 }).tunerNeedlePrecision).toBe(2);
    expect(normalizeAppSettings({ tunerNeedlePrecision: '4' }).tunerNeedlePrecision).toBe(2);
    expect(normalizeAppSettings({}).tunerNeedlePrecision).toBe(2);
  });

  it('leaves Auto Standby off unless it was explicitly enabled', () => {
    expect(normalizeAppSettings({}).standbyEnabled).toBe(false);
    expect(normalizeAppSettings({ standbyEnabled: 'yes' }).standbyEnabled).toBe(false);
    expect(normalizeAppSettings({ standbyEnabled: true }).standbyEnabled).toBe(true);
    expect(normalizeAppSettings({ standbyEnabled: false }).standbyEnabled).toBe(false);
  });

  it('keeps offered standby delays and falls back for anything else', () => {
    expect(normalizeAppSettings({ standbyLightAfterMinutes: 20 }).standbyLightAfterMinutes).toBe(
      20,
    );
    // A hand-edited file must not be able to ask for a near-instant timeout.
    expect(normalizeAppSettings({ standbyLightAfterMinutes: 0.01 }).standbyLightAfterMinutes).toBe(
      10,
    );
    expect(normalizeAppSettings({ standbyLightAfterMinutes: '5' }).standbyLightAfterMinutes).toBe(
      10,
    );
    expect(normalizeAppSettings({}).standbyLightAfterMinutes).toBe(10);
  });

  it('treats a zero deep-standby delay as the real "never" value', () => {
    expect(normalizeAppSettings({}).standbyDeepAfterMinutes).toBe(0);
    expect(normalizeAppSettings({ standbyDeepAfterMinutes: 0 }).standbyDeepAfterMinutes).toBe(0);
    expect(normalizeAppSettings({ standbyDeepAfterMinutes: 30 }).standbyDeepAfterMinutes).toBe(30);
    expect(normalizeAppSettings({ standbyDeepAfterMinutes: 7 }).standbyDeepAfterMinutes).toBe(0);
  });

  it('keeps an offered wake threshold and falls back to the default', () => {
    expect(normalizeAppSettings({ standbyWakeThresholdDb: -40 }).standbyWakeThresholdDb).toBe(-40);
    expect(normalizeAppSettings({ standbyWakeThresholdDb: 12 }).standbyWakeThresholdDb).toBe(-50);
    expect(normalizeAppSettings({}).standbyWakeThresholdDb).toBe(-50);
  });

  it('normalizes looper session cleanup preferences', () => {
    expect(normalizeAppSettings({}).looperSessionAutoCleanup).toBe(true);
    expect(normalizeAppSettings({ looperSessionAutoCleanup: false }).looperSessionAutoCleanup).toBe(
      false,
    );
    expect(
      normalizeAppSettings({ looperSessionAutoCleanupLimit: 7.6 }).looperSessionAutoCleanupLimit,
    ).toBe(8);
    expect(
      normalizeAppSettings({ looperSessionAutoCleanupLimit: 0 }).looperSessionAutoCleanupLimit,
    ).toBe(1);
    expect(
      normalizeAppSettings({ looperSessionAutoCleanupLimit: 5000 }).looperSessionAutoCleanupLimit,
    ).toBe(999);
    expect(
      normalizeAppSettings({ looperSessionAutoCleanupLimit: 'many' }).looperSessionAutoCleanupLimit,
    ).toBe(20);
  });

  it('keeps a known looper view and defaults malformed values to Simple', () => {
    expect(normalizeAppSettings({}).looperViewMode).toBe('simple');
    expect(normalizeAppSettings({ looperViewMode: 'expert' }).looperViewMode).toBe('expert');
    expect(normalizeAppSettings({ looperViewMode: 'advanced' }).looperViewMode).toBe('simple');
  });

  it('keeps a known noise gate view and defaults malformed values to Simple', () => {
    expect(normalizeAppSettings({}).noiseGateViewMode).toBe('simple');
    expect(normalizeAppSettings({ noiseGateViewMode: 'expert' }).noiseGateViewMode).toBe('expert');
    expect(normalizeAppSettings({ noiseGateViewMode: 'pro' }).noiseGateViewMode).toBe('simple');
  });

  it('keeps a known metronome view and defaults malformed values to Simple', () => {
    expect(normalizeAppSettings({}).metronomeViewMode).toBe('simple');
    expect(normalizeAppSettings({ metronomeViewMode: 'expert' }).metronomeViewMode).toBe('expert');
    expect(normalizeAppSettings({ metronomeViewMode: false }).metronomeViewMode).toBe('simple');
  });

  it('keeps a known packages view and defaults malformed values to Simple', () => {
    expect(normalizeAppSettings({}).packagesViewMode).toBe('simple');
    expect(normalizeAppSettings({ packagesViewMode: 'expert' }).packagesViewMode).toBe('expert');
    expect(normalizeAppSettings({ packagesViewMode: 'full' }).packagesViewMode).toBe('simple');
  });

  it('keeps the song tool mode and defaults malformed values to Perform', () => {
    expect(normalizeAppSettings({ songEditMode: true }).songEditMode).toBe(true);
    expect(normalizeAppSettings({ songEditMode: 'edit' }).songEditMode).toBe(false);
    expect(normalizeAppSettings({}).songEditMode).toBe(false);
  });

  it('drops a malformed MIDI binding map wholesale', () => {
    expect(normalizeAppSettings({}).midiBindings).toEqual({});
    expect(normalizeAppSettings({ midiBindings: 'cc25' }).midiBindings).toEqual({});
    expect(normalizeAppSettings({ midiBindings: [{ type: 'cc' }] }).midiBindings).toEqual({});
  });

  it('keeps well-formed MIDI bindings and drops malformed entries individually', () => {
    const good = { type: 'cc', channel: 1, number: 25 };
    const settings = normalizeAppSettings({
      midiBindings: {
        'rig:0': good,
        tunerToggle: { type: 'note', channel: 16, number: 127 },
        metronomeToggle: { type: 'pc', channel: 2, number: 8 },
        metronomeTapTempo: { type: 'cc', channel: 3, number: 9 },
        songNext: { type: 'cc', channel: 1, number: 80 },
        songBogus: good, // unknown verb in a known family
        sceneNext: { type: 'pc', channel: 0, number: 5 }, // channel below 1
        scenePrev: { type: 'cc', channel: 1, number: 128 }, // number above 127
        rigNext: { type: 'aftertouch', channel: 1, number: 3 }, // unknown kind
        'scene:banana': good, // malformed index key
        volumePedal: good, // unknown action
      },
    });
    expect(settings.midiBindings).toEqual({
      'rig:0': good,
      tunerToggle: { type: 'note', channel: 16, number: 127 },
      metronomeToggle: { type: 'pc', channel: 2, number: 8 },
      metronomeTapTempo: { type: 'cc', channel: 3, number: 9 },
      songNext: { type: 'cc', channel: 1, number: 80 },
    });
  });

  it('keeps a known active tool and drops unknown ids', () => {
    expect(normalizeAppSettings({ activeTool: 'looper' }).activeTool).toBe('looper');
    expect(normalizeAppSettings({ activeTool: 'metronome' }).activeTool).toBe('metronome');
    expect(normalizeAppSettings({ activeTool: 'setlist' }).activeTool).toBe('setlist');
    expect(normalizeAppSettings({ activeTool: 'info' }).activeTool).toBe('info');
    expect(normalizeAppSettings({ activeTool: 'settings' }).activeTool).toBe('settings');
    // A tool from a newer build (or garbage) falls back to a closed panel.
    expect(normalizeAppSettings({ activeTool: 'beatbox' }).activeTool).toBe(null);
    expect(normalizeAppSettings({ activeTool: 7 }).activeTool).toBe(null);
    expect(normalizeAppSettings({}).activeTool).toBe(null);
  });

  it('migrates the pre-rail toolsSidebarOpen boolean to the looper', () => {
    expect(normalizeAppSettings({ toolsSidebarOpen: true }).activeTool).toBe('looper');
    expect(normalizeAppSettings({ toolsSidebarOpen: false }).activeTool).toBe(null);
    // An explicit activeTool always wins over the stale key.
    expect(normalizeAppSettings({ toolsSidebarOpen: true, activeTool: 'looper' }).activeTool).toBe(
      'looper',
    );
  });

  it('validates the song library before the setlists that reference it', () => {
    const settings = normalizeAppSettings({
      songs: [
        { id: 'a', name: 'Opener' },
        { id: 'b' }, // no name — dropped
      ],
      setlists: [{ id: 'l', name: 'Friday', songIds: ['a', 'b'] }],
    });
    expect(settings.songs.map((s) => s.id)).toEqual(['a']);
    // 'b' never reached the library, so the set can't still point at it.
    expect(settings.setlists[0].songIds).toEqual(['a']);
  });

  it('clears selections whose target did not survive normalization', () => {
    const settings = normalizeAppSettings({
      songs: [{ id: 'a', name: 'Opener' }],
      setlists: [{ id: 'l', name: 'Friday', songIds: ['a'] }],
      activeSetlistId: 'l',
      activeSongId: 'deleted',
    });
    expect(settings.activeSetlistId).toBe('l');
    expect(settings.activeSongId).toBe('');
    const orphaned = normalizeAppSettings({ activeSetlistId: 'l', activeSongId: 'a' });
    expect(orphaned.activeSetlistId).toBe('');
    expect(orphaned.activeSongId).toBe('');
  });

  it('strips stray extra properties from a stored MIDI trigger', () => {
    const settings = normalizeAppSettings({
      midiBindings: { 'rig:0': { type: 'cc', channel: 1, number: 25, value: 127, label: 'x' } },
    });
    expect(settings.midiBindings['rig:0']).toEqual({ type: 'cc', channel: 1, number: 25 });
  });
});

describe('uid', () => {
  it('prefixes and never repeats', () => {
    const a = uid('mod');
    const b = uid('mod');
    expect(a.startsWith('mod-')).toBe(true);
    expect(a).not.toBe(b);
  });
});
