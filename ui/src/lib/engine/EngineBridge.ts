import type {
  AppInfo,
  AppSettings,
  AudioDeviceChange,
  AudioDevicesState,
  BlacklistedPlugin,
  EngineBusyState,
  LooperSession,
  MidiEvent,
  MidiTrigger,
  Patch,
  LaneMix,
  PluginInfo,
  Rig,
  RackModule,
  RoutingState,
  SceneState,
  StatusState,
  TemplateParamValue,
} from './types';
import type { BackupState } from './backup';
import type { PluginThumbnailState } from './pluginThumbnails';
import type { PluginFormat } from './legacyPlugins';
import type { UpdateInstallState } from './updateInstall';
import type { InstallFinished, InstallProgress, CatalogueState } from './catalogue';
import type { Tone3000InstallEvent, Tone3000State } from './tone3000';
import type { LookChange } from './moduleAppearance';
import type { BackgroundImagesEvent, CustomBackground, SpectrumFrame } from './rackBackground';

/** A partial update to a module card's look. Per field, `undefined` leaves the
    current value alone and `null` clears it back to the default — so one call
    can change a single dimension without restating the rest. */
export type ModuleStyleUpdate = LookChange;

/** Host controls the UI may write. Live/read-only fields stay out so every
    engine implementation rejects accidental writes at compile time. */
export type SettableStatus = Pick<
  StatusState,
  | 'inputGainDb'
  | 'outputGainDb'
  | 'noiseGateEnabled'
  | 'noiseGateThresholdDb'
  | 'noiseGateHoldMs'
  | 'noiseGateReleaseMs'
  | 'noiseGateAttackMs'
  | 'noiseGateRangeDb'
  | 'noiseGateShape'
  | 'tunerEnabled'
  | 'midiTunerActive'
  | 'feedbackGuardEnabled'
  | 'feedbackMuted'
  | 'outputMuted'
  | 'looperPostChain'
  | 'looperArmEnabled'
  | 'looperArmThresholdDb'
  | 'metronomeBpm'
  | 'metronomeBeatsPerBar'
  | 'metronomeSubdivision'
  | 'metronomeAccents'
  | 'metronomeLevelDb'
>;

/** A signal-path gap where a new module can be inserted. Lane gaps use the
    next module as an anchor; serial gaps use their serial index and, when the
    gap precedes a split at that same index, the split's id. */
export interface ModuleInsertTarget {
  laneId?: string;
  beforeModuleId?: string;
  serialPosition?: number;
  beforeGroupId?: string;
}

/** A destination for moving an existing module: any insert gap, or a brand-new
    lane of a split group. Extends the insert vocabulary rather than reusing it
    verbatim so `insertModule`'s own type never suggests a capability it
    lacks. */
export interface ModuleMoveTarget extends ModuleInsertTarget {
  /** Move the module into a freshly created lane of this split group. When
      set, all other fields are ignored. */
  newLaneForGroupId?: string;
}

/** State reported by a host plugin scan. The UI owns presentation; native
    hosts only report when work starts and how many plugins are available. */
export interface PluginScanState {
  status: 'idle' | 'scanning' | 'complete';
  pluginCount: number;
}

/** A window edge or corner the user can grab to resize the native host
    window from inside the web UI. */
export type WindowResizeEdge =
  'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/**
 * The contract between the UI and the audio engine.
 *
 * `MockEngine` implements this in the browser today; the JUCE
 * WebBrowserComponent bridge implements the same interface in the hosted app,
 * so the UI never changes when we move from mock to real audio.
 *
 * Modules are generic — a module is just a hosted plugin. The rig gives it no
 * semantic identity; the user builds one by mapping knobs onto the plugin's
 * parameters.
 */
export interface EngineBridge {
  /** Insert a module hosting the plugin identified by `pluginId` at the
      selected signal-path gap, optionally pre-applying a saved patch's knob
      mapping and plugin state. The UI drives plugin choice through its own
      module drawer, so no native menu is involved.

      Returns the id the new module will carry, or null if the target could not
      be resolved. The module does not exist yet — creation is asynchronous and
      the id is minted here so both sides agree on it before the plugin has
      loaded — so this is a promise about a future `rackChanged`, not a handle
      to something present. Callers use it to have something ready for the
      module when it lands (the rack switches its control editor on, a fresh
      plugin having no knob mapping yet). */
  insertModule(pluginId: string, target: ModuleInsertTarget, patchId?: string): string | null;

  /** Swap the plugin behind an existing module for another, in place: same
      signal-path position, same lane, same split structure. The old module is
      gone — its id, knob mapping, name, colour and MIDI bindings go with it,
      because none of them mean anything against a different plugin's
      parameters — and the replacement arrives exactly as `insertModule` would
      have built it, patch and all.

      One operation rather than a remove followed by an insert: the engine
      creates the replacement first and only then drops the old module, so a
      plugin that fails to load leaves the rack untouched, the rack never
      passes through a state with a hole in it, and a lane holding a single
      module is not collapsed out from under the replacement.

      Returns the replacement's id on the same terms as `insertModule`. */
  replaceModule(moduleId: string, pluginId: string, patchId?: string): string | null;

  /** Subscribe to the list of plugins the host can instantiate (populated by a
      scan). Returns an unsubscribe function. */
  subscribePlugins(listener: (plugins: PluginInfo[]) => void): () => void;
  removeModule(id: string): void;
  reorder(id: string, toIndex: number): void;
  /** Move an existing module to any signal-path gap — before/after any module
      in any serial segment or lane, across split boundaries, or into a
      brand-new lane of a split group. One atomic engine operation (a single
      graph edit). Coordinates are pre-move UI coordinates; the engine adjusts
      for the module's own removal. */
  moveModule(id: string, target: ModuleMoveTarget): void;

  /** Exchange two existing modules' places in the chain: each takes the
      other's position — and, across a split boundary, the other's lane —
      keeping its own id, plugin, tone, knob mapping, name, colour and MIDI
      bindings.

      One atomic engine operation rather than two moves. The pair of positions
      is fixed, so no gap has to be named, nothing is ever detached, and no
      split's position changes: only the two payloads trade places. */
  swapModules(moduleIdA: string, moduleIdB: string): void;
  setBypass(id: string, bypassed: boolean): void;
  /** Switch whether a module's plugin hears the rig's MIDI (see
      `RackModule.receiveMidi`). Gapless: one MIDI edge in the graph changes,
      the rest of the rig keeps playing. A no-op on a module whose plugin
      takes no MIDI, beyond remembering the choice. */
  setReceiveMidi(id: string, receive: boolean): void;

  /** Set a normalised (0..1) value on the plugin parameter behind a knob. */
  setParam(moduleId: string, paramIndex: number, value: number): void;

  /** Surface a plugin parameter as a new knob (label defaults to its name).
      Pass `pos` to place it in a specific grid cell (column-major). */
  addKnob(moduleId: string, paramIndex: number, pos?: number): void;
  /** Drop a knob from the module's mapping. */
  removeKnob(moduleId: string, knobId: string): void;
  /** Point an existing knob at a different plugin parameter. */
  remapKnob(moduleId: string, knobId: string, paramIndex: number): void;
  /** Move a knob to grid cell `pos` (column-major). Swaps with any knob already
      there; other knobs keep their cells. See `knobLayout.ts`. */
  moveKnob(moduleId: string, knobId: string, pos: number): void;
  /** Rename a knob's user-facing label. An empty name falls back to the
      plugin parameter's own name. */
  renameKnob(moduleId: string, knobId: string, label: string): void;
  /** Toggle a mapping between an interactive control and a read-only meter/tuner
      display. A meter never sends `setParam`; it only reflects the live value.
      Enabling the meter clears any learned MIDI binding — meters never carry
      one (see setKnobMidi), and a binding kept invisibly would re-arm on
      convert-back. */
  setKnobMeter(moduleId: string, knobId: string, isMeter: boolean): void;
  /** Toggle a meter between left-origin (unipolar) and centre-origin (bipolar)
      fill. Only meaningful for a mapping already flagged as a meter. */
  setKnobMeterBipolar(moduleId: string, knobId: string, bipolar: boolean): void;
  /** Bind (or clear with null) the MIDI trigger driving a knob's parameter.
      Meters never carry a binding. Persisted with the rig content; patches
      never carry it. */
  setKnobMidi(moduleId: string, knobId: string, trigger: MidiTrigger | null): void;
  /** Set a module's user-facing display name. Persisted by the engine (survives
      restarts and travels with rigs); an empty name reverts to the plugin name. */
  renameModule(moduleId: string, name: string): void;
  /** Apply a partial update to the module card's look — accent colour, style
      variant, icon, texture, picture (see `ModuleStyleUpdate` for the undefined/null
      semantics). Persisted by the engine and travels with rigs and patches. */
  setModuleStyle(moduleId: string, style: ModuleStyleUpdate): void;
  /** Bind (or clear with null) the MIDI press trigger that toggles this
      module's bypass. Persisted with the rig content. */
  setModuleMidi(moduleId: string, trigger: MidiTrigger | null): void;

  /** Save a module's current knob mapping *and* the plugin's own full state —
      every setting, mapped or not, including non-parameter state such as a
      loaded capture or impulse response — as a new named, reusable patch.
      An empty name falls back to the plugin name. Resolves with the new
      patch's id once the tone has been captured, or null if the module is
      gone; nothing may adopt the patch as active before it resolves, since a
      patch offered early could be loaded before it has a tone. An existing
      name is not a match: identity is the id, so this always creates. */
  savePatch(moduleId: string, name: string): Promise<string | null>;
  /** Recapture a module's live knob mapping and plugin state into an existing
      patch (the "update" action), keeping its id and name. */
  updatePatch(patchId: string, moduleId: string): Promise<void>;
  /** Replace a module's knob mapping with a saved patch's, and restore the
      plugin state it was saved with — so loading a patch is audible. A patch
      whose capture failed, or whose file cannot be read, applies its mapping
      only. Also *commits* a preview of that module (see `previewPatch`): the
      patch the pointer was resting on is the patch being chosen. */
  loadPatch(moduleId: string, patchId: string): void;
  /** Show a patch on a live module without committing to it: its knob mapping,
      card look and provenance go on, so the module renders as the patch would
      make it — but the plugin's own tone is **not** applied, so nothing about
      the sound changes and the preview costs nothing to undo. The module's
      metadata is snapshotted on the first preview of a run and put back by
      `cancelPatchPreview`; previewing a second patch keeps that first snapshot,
      so a walk down the menu still returns to where it started. Previewing a
      different module ends the previous module's run first. */
  previewPatch(moduleId: string, patchId: string): void;
  /** End a preview run without choosing anything, putting back the mapping and
      look the module had before it. A no-op when this module is not being
      previewed — including after `loadPatch` committed a run, so a menu closing
      behind a choice cannot undo it. */
  cancelPatchPreview(moduleId: string): void;
  /** Put a module's knobs back to the tone template (issue #105): its mapping
      becomes the template's knobs in the template's cells, and every parameter
      the template holds a value for is set to it (`AppSettings.tone3000TemplateKnobs`
      / `tone3000TemplateValues`). Nothing else moves — the loaded tone, the
      card's look and its TONE3000 credit stay, and a knob that survives the
      reset keeps its learned MIDI trigger. Ends a preview of that module first,
      like a capture. Offered on NAM modules only, by the rack, and only when
      the knobs differ from the template (`matchesToneTemplate`). */
  resetKnobsToToneTemplate(moduleId: string): void;
  /** Rename a saved patch. An empty name is ignored. A patch marked
      `readOnly` (one installed from a pack) is not the user's to rename. */
  renamePatch(patchId: string, name: string): void;
  /** File a saved patch under a drawer heading of the user's own choosing,
      or clear it with '' so the heading is derived again (see
      `Patch.category`). A `readOnly` patch is not the user's to refile —
      its pack's category applies. */
  setPatchCategory(patchId: string, category: string): void;
  /** Change a saved patch's look — colour, style, icon, texture and picture
      choice — and nothing else: no capture, so the tone, the knob mapping, the
      category and any TONE3000 provenance stay exactly as stored (issue #91).
      Per field, `undefined` leaves it alone and a value sets it; `null` asks
      for the default *explicitly*, so loading the patch clears that field on
      the card rather than leaving the card's own value standing, which is
      what an unset field does. Modules already playing the patch keep their
      look, as they keep their title after a rename. Ignored for a `readOnly`
      patch, like rename. */
  setPatchLook(patchId: string, look: ModuleStyleUpdate): void;
  /** Forget a saved patch. Ignored for a `readOnly` patch — uninstalling its
      pack is what removes it. */
  deletePatch(patchId: string): void;
  /** Subscribe to the saved-patches list: the user's own, then any installed
      from a pack (those carry `readOnly`). Returns an unsubscribe function. */
  subscribePatches(listener: (patches: Patch[]) => void): () => void;

  // --- TONE3000 -----------------------------------------------------------
  // Amp captures and impulse responses from the TONE3000 community, downloaded
  // into ordinary patches. The engine owns the account, the network and the
  // files: nothing here takes a token, a URL or a byte of model data, and a
  // downloaded tone becomes a patch like any other — it appears in the drawer,
  // in this plugin's patch menu, and in a saved rig with no extra machinery.

  /** Subscribe to the TONE3000 session: whether an account is connected, who,
      what this build's key is allowed to do, and what has been downloaded.
      Replays the last known value. Returns an unsubscribe function. */
  subscribeTone3000(listener: (state: Tone3000State) => void): () => void;
  /** Ask the engine to push the session state again — same
      dropped-while-occluded reasoning as `refreshAppInfo`. */
  refreshTone3000(): void;
  /** Open TONE3000 — its own window, showing its own pages, straight to the
      catalogue. There is no in-app browser and no step in between: this is the
      one call that starts everything, and a tone the user picks over there is
      downloaded, turned into a patch and (with `moduleId`) loaded onto that
      module without another round trip.

      The window reopens where it was left — same page, same size, same monitor
      — so calling this twice in a session is not two fresh starts.

      Answers arrive on `subscribeTone3000` and `subscribeTone3000Install`, so a
      user who closes the window without picking anything still leaves the UI in
      a settled state. */
  tone3000Browse(options?: {
    /** The module a picked tone should land on. Omitted, the tone becomes a
        drawer patch built from the plugin's factory state. */
    moduleId?: string;
    /** The installed Neural Amp Modeler to build the state from. */
    pluginId?: string;
    /** "1", "2" or "custom" — TONE3000 lists one at a time. Also what decides
        which model is picked when a tone carries several. Omitted (or not one
        of the three), the engine keeps the architecture it last browsed by,
        which it persists; TONE3000 itself is always sent one. */
    architecture?: string;
    /** The tone template's parameter values (`AppSettings.tone3000TemplateValues`).
        Applied to the factory state when a tone is built with no module to
        start from; a tone landing on `moduleId` keeps that module's settings.
        Stated on every open — omitted means the plugin's defaults. */
    templateValues?: TemplateParamValue[];
  }): void;
  /** Forget the connected account and its tokens — and the page the window was
      left on, which belongs to that session. Downloaded models and the patches
      made from them are the user's and are left alone. */
  tone3000Disconnect(): void;
  /** Record that the partnership splash has been shown, so it is shown once
      ever rather than once per session. */
  tone3000SplashSeen(): void;
  /** Switch a module to another of its tone's captures. The engine points the
      plugin's live state at that model's file — so the player's own gain, EQ
      and gate survive — and downloads the capture first if it is not already
      there. Resolves false if it could not be loaded. */
  tone3000SelectModel(moduleId: string, modelId: number): Promise<boolean>;
  /** Abandon a download in flight. The only interruption the page can make to
      a run it did not start. */
  tone3000CancelInstall(): void;
  subscribeTone3000Install(listener: (event: Tone3000InstallEvent) => void): () => void;
  /** Fetch a patch's model again if its file is gone, and repoint the patch at
      this machine's copy. Also what makes a patch shared from another computer
      — or another operating system — playable rather than silent. Resolves
      false if the tone is no longer available. */
  tone3000Repair(patchId: string): Promise<boolean>;
  /** Which patches point at a model file that is not on disk, by patch id. */
  tone3000Verify(): Promise<Set<string>>;

  /** Save the entire current signal chain as a new named, recallable rig —
      plugin order, per-slot knob mappings, bypass state, and full plugin tone.
      An empty name falls back to a default. An existing name is not a match:
      identity is the id, so this always creates a rig. Overwriting one is
      `updateRig`.

      Resolves with the new rig's id once it is durably stored, or null if the
      capture or the write failed. Nothing may present the rack as saved — clear
      an unsaved-changes marker, adopt a baseline — before this resolves. */
  saveRig(name: string): Promise<string | null>;
  /** Overwrite a saved rig's stored chain with the live one, keeping its id,
      name and place in the list. Resolves true once it is durably stored; false
      if the rig is unknown, another whole-rack operation is in flight, or the
      capture or the write failed — with the same rule as `saveRig`, nothing may
      present the rack as saved before this resolves. */
  updateRig(rigId: string): Promise<boolean>;
  /** Rename a saved rig. An empty name is ignored (rigs must stay named).
      Duplicate names are allowed: the name is display metadata only. */
  renameRig(rigId: string, name: string): void;
  /** Replace the whole chain with a saved rig: tears down the current modules
      and rebuilds them from the snapshot. Resolves true once the chain has been
      rebuilt; false if the rig file was unreadable or corrupt, or the apply
      failed — in which case the rack is whatever the failure left behind, and
      the caller must not adopt the rig as active. */
  loadRig(rigId: string): Promise<boolean>;
  /** Start from an empty chain: tears down every module and clears all parallel
      routing, leaving no rig active. May return a promise that resolves once
      the chain is cleared, so a follow-up save captures the empty rack. */
  newRig(): void | Promise<void>;
  /** Forget a saved rig. */
  deleteRig(rigId: string): void;
  /** Move a rig to another slot in the saved-rigs list. Presentational — it
      sets the menu order and, with it, the order of the rig-switch buttons. */
  moveRig(rigId: string, toIndex: number): void;
  /** Subscribe to the saved-rigs list. Returns an unsubscribe function. */
  subscribeRigs(listener: (rigs: Rig[]) => void): () => void;

  // --- Scenes (lightweight snapshots inside the current rig) ---------------

  /** Capture the current mapped parameter values, bypass states, and lane
      state as a new named scene of the current rig; it becomes active. An
      empty name falls back to a default. Scenes never store plugin binary
      state, so applying one is dropout-free. */
  saveScene(name: string): void;
  /** Recapture the live state into an existing scene (the "update" action on
      a drifted scene). */
  updateScene(sceneId: string): void;
  /** Apply a scene in real time — batched parameter/bypass/lane writes, no
      graph rebuild. The scene becomes active. */
  applyScene(sceneId: string): void;
  /** Rename a scene. An empty name is ignored. */
  renameScene(sceneId: string, name: string): void;
  /** Forget a scene. */
  deleteScene(sceneId: string): void;
  /** Move a scene to another slot in the current rig's scene list. Scenes are
      independent snapshots, so this is presentational — it sets the menu order
      and the order of the scene-switch buttons. */
  moveScene(sceneId: string, toIndex: number): void;
  /** Subscribe to the current rig's scene list and active selection. */
  subscribeScenes(listener: (state: SceneState) => void): () => void;

  // --- Parallel routing (split / merge) -----------------------------------

  /** Split the chain into parallel lanes at the given module: the module moves
      into the first lane and a second, empty lane is created alongside it, so
      the signal fans out and sums back together. */
  createSplit(atModuleId: string): void;
  /** Add an empty lane to a split group. Modules go into it afterwards through
      the lane's own insertion points, so creating a lane and filling it stay
      two separate, undoable-in-isolation steps. */
  addLane(groupId: string): void;
  /** Remove a parallel lane and every module in it — deleting a branch, not
      rerouting it back into the serial chain. The split collapses automatically
      if fewer than two lanes would remain, and only the surviving lane's
      modules return to the serial chain. */
  removeLane(laneId: string): void;
  /** Move a lane to another slot within its group. Lanes sum in parallel, so
      this is presentational — but it re-labels them, since A/B/C follow the
      lane's position. The lane keeps its modules, mix and switch selection. */
  moveLane(laneId: string, toIndex: number): void;
  /** Rename a lane. An empty name restores its positional default (A, B, C…). */
  renameLane(laneId: string, name: string): void;
  /** Bind (or clear with null) the MIDI press trigger that makes this lane its
      group's active switch lane. Persisted with the rig content. */
  setLaneMidi(laneId: string, trigger: MidiTrigger | null): void;
  /** Update a lane's merge mix (any subset of gain / pan / muted / soloed). */
  setLaneMix(laneId: string, mix: Partial<Omit<LaneMix, 'id'>>): void;
  /** Enable/select the exclusive switch for a split, or disable it with null. */
  setLaneSwitch(groupId: string, activeLaneId: string | null): void;
  /** Subscribe to the parallel-routing topology. Returns an unsubscribe function. */
  subscribeRouting(listener: (routing: RoutingState) => void): () => void;

  /** Subscribe to the engine's whole-rack busy state (rig loads, session
      restore). The UI locks the workspace while the engine is busy. */
  subscribeBusy(listener: (state: EngineBusyState) => void): () => void;

  /** Subscribe to the plugin-internal drift flag: true when a hosted plugin
      has changed its own state (edits in its native editor, program switches)
      since the rig was last saved or loaded — changes invisible to the rack
      signature but captured by a rig save. Replays the current value. */
  subscribeToneDirty(listener: (dirty: boolean) => void): () => void;

  /** Open the plugin's own native editor window (native engine only). */
  openEditor(id: string): void;

  /** Scan the system for plugins (native engine only). */
  scanPlugins(): void;
  /** Subscribe to plugin-scan progress so it can be presented inside the web UI. */
  subscribePluginScan(listener: (state: PluginScanState) => void): () => void;

  /** Subscribe to the plugin files the scanner skips (blacklisted because a
      scan was interrupted while loading them). Replays the last known list.
      Returns an unsubscribe function. */
  subscribeBlacklistedPlugins(listener: (entries: BlacklistedPlugin[]) => void): () => void;
  /** Ask the engine to re-push the blacklist — same dropped-while-occluded
      reasoning as refreshAppInfo. */
  refreshBlacklistedPlugins(): void;
  /** Clear `paths` from the blacklist — the whole list when omitted — and
      rescan, so the plugins are retried straight away. Refused (silently, with
      a corrective push of the unchanged list) while a scan is running. */
  retryBlacklistedPlugins(paths?: string[]): void;

  /** Subscribe to the folders the user added to the plugin search path, as
      absolute paths in the order they were added. Replays the last known list.
      Its own stream rather than a field of `appInfo`, because these are paths
      under the user's home and `appInfo` is what the diagnostics paste into a
      public issue. Returns an unsubscribe function. */
  subscribePluginFolders(listener: (folders: string[]) => void): () => void;
  /** Ask the engine to re-push the folder list — same dropped-while-occluded
      reasoning as refreshAppInfo. */
  refreshPluginFolders(): void;
  /** Add a folder. No payload: the engine opens the OS folder picker and the
      user names it, so the page never passes a path in. The picked folder is
      appended, pushed on `subscribePluginFolders`, and scanned at once. */
  addPluginFolder(): void;
  /** Stop searching `path` and forget the plugins found under it. Refused
      (with a corrective push of the unchanged list) while a scan is running. */
  removePluginFolder(path: string): void;

  /** Subscribe to the module drawer's pictures of plugins and to how the
      last capture or choice the user asked for went (see
      pluginThumbnails.ts). Replays the last known state. The engine takes the
      first picture by itself the first time a plugin's own editor is opened.
      Returns an unsubscribe function. */
  subscribePluginThumbnails(listener: (state: PluginThumbnailState) => void): () => void;
  /** Capture the editor of the plugin `pluginId` (a `PluginInfo.id`) as its
      picture, replacing any it had. Asked for from the drawer, where the
      plugin need not be in the rack: the engine creates it off the signal
      chain, shows its editor for a moment and reads it back — a one-plugin
      run of `captureAllPluginThumbnails`, crash guard included, and like it
      standalone only (HostCapabilities.thumbnailBatch). Capturing a plugin
      by hand takes it off the crash list. The outcome arrives as a status. */
  capturePluginThumbnail(pluginId: string): void;
  /** Let the user pick an image file for the plugin `pluginId`. No path
      crosses the bridge: the engine opens the OS file dialog. */
  choosePluginThumbnail(pluginId: string): void;
  /** Forget a plugin's picture; its drawer chip goes back to plain text. */
  removePluginThumbnail(plugin: { name: string; format?: PluginFormat }): void;
  /** Capture the pictures of many plugins in one run: each is loaded, its
      editor opened on screen for a moment and read back, then closed, one at
      a time (HostCapabilities.thumbnailBatch — the standalone only). Progress
      arrives as `batch` on `subscribePluginThumbnails`. */
  captureAllPluginThumbnails(pluginIds: string[]): void;
  /** End a run after the plugin on screen. */
  stopPluginThumbnailBatch(): void;

  /** Subscribe to the plugin catalogue joined with what is installed.
      Replays the last known state. Returns an unsubscribe function. */
  subscribeCatalogue(listener: (state: CatalogueState) => void): () => void;
  /** Ask the engine to re-resolve the catalogue and push it. Called when the
      Packages panel opens, so a user who has just come online doesn't have to
      restart to see the current list. */
  refreshCatalogue(): void;
  /** Subscribe to per-package install progress. Unlike the request/response
      flows, this is a plain stream: a download runs for minutes, well past the
      request timeout. */
  subscribeInstallProgress(listener: (event: InstallProgress) => void): () => void;
  /** Subscribe to the end of an install run. May be missed if the window was
      occluded when it fired, so treat it as a convenience — the authoritative
      state arrives via subscribeCatalogue. */
  subscribeInstallFinished(listener: (result: InstallFinished) => void): () => void;
  /** Download and install the named plugins, in order. Ids not in the
      catalogue are ignored; a run already in flight is refused.

      Pass `bundleId` when the run came from a bundle's own button: the engine then
      records which edition of that bundle the user has, so a bundle that later
      gains a plugin can offer an update even though every plugin already
      installed is current.

      Pass `rescanAll` to end the run with a scan of the whole plugin search
      path instead of the managed directory alone. Only the first-run starter
      install does: that machine has never been scanned, so the plugins the
      user already had in their own folders are found in the same step —
      everywhere else the narrow scan is the point, since the installer can
      only have written to one folder. */
  installPackages(ids: string[], bundleId?: string, rescanAll?: boolean): void;
  /** Subscribe to whether the engine's own first-run starter-bundle install is
      running. The engine decides and starts that run itself — it is the one
      install nobody clicked — so this exists purely so the empty rack can say
      what those first minutes are about instead of looking broken. Replays the
      current value; false for every launch after the first. */
  subscribeStarterInstall(listener: (running: boolean) => void): () => void;
  /** Stop the running install at the next checkpoint. Packages already
      installed stay installed. */
  cancelInstall(): void;
  /** Delete the named packages' plugin files. Only files Plectrify recorded
      installing are removed, so a plugin the user installed by other means is
      never touched. A plugin loaded in the live rack holds its file open and
      reports `locked` instead of being half-removed. */
  uninstallPackages(ids: string[]): void;

  // --- Audio device --------------------------------------------------------
  // The setup wizard's half of the engine. Everything the native
  // AudioDeviceSelectorComponent below would ask for, asked in the app's own
  // language and in an order a guitarist can answer: which interface, which
  // jack, how much latency. The engine still owns every decision that needs a
  // device open — the page names things, it never opens them.

  /** Subscribe to the audio device choice: the driver families, what is open,
      and what that device offers. Replays the last known state; empty until the
      first push. Returns an unsubscribe function. */
  subscribeAudioDevices(listener: (state: AudioDevicesState) => void): () => void;
  /** Ask the engine to push the device state again. `rescan` re-enumerates the
      driver families, which on Windows loads every installed ASIO driver in
      turn — slow, and occasionally a vendor dialog — so it is what a Refresh
      button sends and never what an opening panel does. */
  refreshAudioDevices(rescan?: boolean): void;
  /** Change any part of the open device. Absent fields are left alone (see
      `AudioDeviceChange`). No result: the engine re-pushes what the driver
      actually settled on, which is not always what was asked for — a rate or a
      block size the hardware refuses comes back as the nearest one it took. */
  setAudioDevice(change: AudioDeviceChange): void;
  /** Arm per-channel input metering. The one thing that makes "which jack is
      your guitar in?" answerable by playing rather than by guessing: while
      armed, the engine taps every enabled input channel of the device and
      streams their peaks. Costly enough to be deliberate — hold it only while
      something is showing the meters. */
  watchInputLevels(watching: boolean): void;
  /** Subscribe to those peaks, one linear value per enabled input channel,
      indexed as `AudioDevicesState.inputChannels` is. A stream, not state:
      nothing is replayed, and nothing arrives unless `watchInputLevels` is
      armed. */
  subscribeInputLevels(listener: (peaks: number[]) => void): () => void;

  // --- The rack's background (issue #92) -----------------------------------
  /** Arm the output's level and spectrum for the live backgrounds. Hold it
      only while a live background is drawing: disarmed, the audio thread pays
      one load per block and the engine pushes nothing. Not activity — a
      background reacting to the guitar never holds standby off. */
  watchSpectrum(watching: boolean): void;
  /** Subscribe to the spectrum, ~30 Hz while armed. A stream, not state:
      nothing is replayed. */
  subscribeSpectrum(listener: (frame: SpectrumFrame) => void): () => void;
  /** Subscribe to the user's own background images. Replays the current list
      on subscribe (with no event); the push that answers Choose image… carries
      `added` or `error`. */
  subscribeBackgroundImages(
    listener: (images: CustomBackground[], event?: BackgroundImagesEvent) => void,
  ): () => void;
  /** Open the engine's file dialog to add an image. The page names no path;
      the outcome arrives on `subscribeBackgroundImages`. */
  chooseBackgroundImage(): void;
  /** Delete one of the user's images. A choice naming it then draws nothing. */
  removeBackgroundImage(id: string): void;
  /** The working rack's own background choice — `undefined` follows the
      global setting. Saved with rigs and the working session. */
  subscribeRigBackground(listener: (choice: string | undefined) => void): () => void;
  /** Set the working rack's own background. With `rigId`, the choice is also
      written into that rig's file at once (that one field, nothing else), so a
      look chosen for a rig does not wait on an Update rig. */
  setRigBackground(choice: string | undefined, rigId?: string): void;

  /** Open the native audio-device settings dialog (native engine only). The
      wizard above covers what a player has to answer; this is still the way to
      everything else — channel masks, exclusive modes, MIDI devices. */
  openAudioSettings(): void;

  /** Hand an `https://` URL to the user's default browser. The host UI has no
      tabs, so an ordinary link would navigate the app itself away. */
  openExternalUrl(url: string): void;

  /** Begin an OS-native window resize from the given edge, in response to a
      pointer-down on an invisible edge strip (native engine only). The OS
      takes over the drag from there. */
  startWindowResize(edge: WindowResizeEdge): void;

  /** Ask the plugin editor to become this size, in CSS pixels (which are the
      editor's own points — the page fills it). The plugin-host counterpart of
      startWindowResize: a DAW owns the plugin window's frame, but AUv2 gives
      it no way to learn the view is resizable, so no AU host offers frame
      dragging — the page draws its own grip instead and drives the size
      through here. A no-op everywhere else. */
  setEditorSize(width: number, height: number): void;

  /** Write every rig, patch, the working session and the app's preferences to
      one archive, at a path the user picks in a native save dialog.

      Standalone only (HostCapabilities.backup) — a DAW session's rack rides its
      project document, not this. Fire-and-forget rather than a promise: the
      user may sit in a file dialog for minutes, far past the bridge's request
      deadline, so the outcome arrives on subscribeBackup instead. */
  createBackup(): void;
  /** Replace this machine's rigs, patches, working session and preferences with
      an archive's, chosen in a native open dialog.

      Destructive and total — the engine writes a one-level undo snapshot beside
      the data root first. Confirm before calling. The page must reload once the
      state reports `done`: the engine has replaced the files under it, and the
      reload is what re-reads them. */
  restoreBackup(): void;
  /** Erase this installation's rigs, patches, songs, settings, audio setup,
      loop recordings and TONE3000 sign-in, and restart as a fresh install
      would — setup wizard included. Installed plugins and downloaded captures
      stay, and so does the plugin scan.

      Destructive and total — the engine snapshots rigs, patches, songs and
      settings into a backup beside the data root first (what a backup holds;
      loop recordings and the audio setup are not in it). Confirm before
      calling, saying so. Refused while a Plectrify plugin runs in another
      app, which shares the data root. The app restarts on success, so the
      only outcome that ever arrives is a `failed` one (action `reset`) — or,
      on the launch after a reset that could not remove everything, a `failed`
      one naming what is still there. */
  resetApp(): void;
  /** Subscribe to the progress and outcome of the three calls above. Returns
      an unsubscribe function. */
  subscribeBackup(listener: (state: BackupState) => void): () => void;

  /** Download the newest release's installer, verify it against the release
      manifest, run it silently and quit so it can replace the files; the
      installer relaunches the new version when it is done.

      Windows and macOS standalone only (HostCapabilities.selfUpdate). Fire-and-forget
      rather than a promise, like installPackages: a download runs for a minute
      or more, far past the bridge's request deadline, so the run reports on
      subscribeUpdateInstall instead. The engine refuses while a Plectrify
      plugin runs in another app (which holds the files the update replaces)
      and while a package install is in flight; a declined UAC prompt comes
      back as `idle`, not as a failure. Ignored while a run is in flight. */
  installUpdate(): void;
  /** Stop a download in progress; the state returns to idle. Nothing to cancel
      once the installer has been started. */
  cancelUpdateInstall(): void;
  /** Subscribe to the run's state. Replays the last known state, so a page
      reloaded mid-download picks it up where it stands. Returns an
      unsubscribe function. */
  subscribeUpdateInstall(listener: (state: UpdateInstallState) => void): () => void;

  /** Update application preferences. These are persisted independently of
      rigs and the working session. */
  setAppSettings(settings: Partial<AppSettings>): void;
  /** Resolves once the stored preferences have been read — or once it is
      settled that there are none.

      `subscribeAppSettings` replays the *defaults* to a subscriber before the
      file has come back, which is right for everything that renders (a theme, a
      zoom) and wrong for the handful of fields whose default means "this has
      never happened here". `setupCompleted` is one: acting on its default would
      walk an existing user through first-run setup for the half-second before
      their settings land. Await this first. */
  settingsReady(): Promise<void>;
  /** Subscribe to application preferences. Returns an unsubscribe function. */
  subscribeAppSettings(listener: (settings: AppSettings) => void): () => void;

  /** Subscribe to the host's own facts — version, build provenance, machine,
      audio device, plugin-library sizes. Replays the last known value, so a late
      subscriber (the About dialog) needs no re-request. Returns an unsubscribe
      function. */
  subscribeAppInfo(listener: (info: AppInfo) => void): () => void;
  /** Ask the engine to re-push its facts. They change (audio device, plugin
      counts) and a push can be dropped while the window is occluded, so the
      About dialog asks again when it opens rather than trusting the cache. */
  refreshAppInfo(): void;

  /** Drive Auto Standby directly. 'wake' brings the rig back (the only thing
      the user can click while it is parked); 'sleep' engages standby now,
      without waiting out the countdown; 'activity' just restarts the countdown
      and is what the UI's throttled interaction ping sends.

      The standby *preference* travels through setAppSettings — this is only for
      the verbs, which "absent field means no change" cannot express. */
  standbyCommand(action: 'wake' | 'sleep' | 'activity'): void;

  /** Subscribe to the raw MIDI trigger stream: batches of CC / PC / note-on
      messages from every connected MIDI input, already filtered engine-side.
      A stream, not state — nothing is replayed on subscribe. What a message
      *means* (rig/scene switch, tuner toggle, MIDI learn) is decided by the
      subscriber against AppSettings.midiBindings (see midi.ts). */
  subscribeMidiEvents(listener: (events: MidiEvent[]) => void): () => void;
  /** Subscribe to the names of the auto-opened MIDI inputs (every device on
      the machine, hot-plug included). Replays the last known list. */
  subscribeMidiDevices(listener: (devices: string[]) => void): () => void;
  /** Ask the engine to re-push the open-input list — a push can be dropped
      while the window is occluded, so the MIDI settings dialog asks again when
      it opens rather than trusting the cache (same pattern as refreshAppInfo). */
  refreshMidiDevices(): void;

  /** Drive the built-in looper. 'toggle' is the pedal's main action, cycling
      record -> play -> overdub (and restarting a stopped loop); the other
      verbs are direct. Verbs rather than state, like standbyCommand — the
      looper's actual state comes back through subscribeStatus. */
  looperCommand(action: 'toggle' | 'stop' | 'clear' | 'undo'): void;

  /** Toggle the practice click or restart its bar on the next audio block. */
  metronomeCommand(action: 'toggle' | 'sync'): void;

  /** Subscribe to the looper's session archive (loops saved by 'clear'),
      newest first. Replays the current list. Returns an unsubscribe function. */
  subscribeLooperSessions(listener: (sessions: LooperSession[]) => void): () => void;
  /** Load an archived session back into the looper. It starts playing from
      the beginning. A loop currently held is archived first
      through the normal clear path, so loading never destroys audio. Resolves
      true once the loop is actually in place. */
  loadLooperSession(id: string): Promise<boolean>;
  /** Forget an archived session and delete its audio file. */
  deleteLooperSession(id: string): void;
  /** Change an archived session's display name. Empty names are ignored. */
  renameLooperSession(id: string, name: string): void;
  /** Exempt a session from the archive's size cap (kept = never
      auto-discarded), or re-subject it. */
  setLooperSessionKept(id: string, kept: boolean): void;
  /** Open the sessions folder in the OS file browser (native engine only). */
  revealLooperSessions(): void;

  /** Update one or more host controls, including the transient MIDI tuner and
      the looper's placement and arming preferences. */
  setStatus(status: Partial<SettableStatus>): void;
  /** Subscribe to live master meters and tuner state. */
  subscribeStatus(listener: (status: StatusState) => void): () => void;

  /** Subscribe to rack changes (incl. values pushed from the engine).
      Returns an unsubscribe function. */
  subscribeRack(listener: (rack: RackModule[]) => void): () => void;
}
