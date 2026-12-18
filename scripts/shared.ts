/**
 * Platform-neutral plumbing shared by the dev-loop and release scripts
 * (run.windows.ts / run.macos.ts / release.windows.ts / release.macos.ts):
 * thin spawn helpers that actually fail on failure, the repo root, hashing,
 * and the Vite dev-server probe both dev loops use.
 */
import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEV_SERVER_URL } from './devServer.ts';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function fail(message: string): never {
  console.error(`\nerror: ${message}`);
  process.exit(1);
}

export interface RunOptions {
  cwd?: string;
  /** Windows needs a shell to launch .cmd shims (pnpm, winget). Never used
      with untrusted argument strings — and see `pnpm()` for why a shell also
      means the arguments have to be quoted. */
  shell?: boolean;
  env?: NodeJS.ProcessEnv;
}

/** Run a command with inherited stdio; exit on a non-zero status. The default
    the .ps1 scripts had to build by hand (Assert-NativeSuccess / Invoke-Native)
    — never continue past a failed step to a stale launch or a broken package. */
export function run(step: string, command: string, args: string[], options: RunOptions = {}): void {
  console.log(`==> ${step}`);
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    stdio: 'inherit',
    shell: options.shell ?? false,
    env: options.env,
  } satisfies SpawnSyncOptions);
  if (result.status !== 0) fail(`${step} failed with exit code ${result.status ?? 'none'}.`);
}

/** Run pnpm — the one command these scripts cannot spawn directly, and so the
    one whose arguments have to be quoted.

    pnpm's Windows entry point is `pnpm.cmd`, and Node refuses to launch a .cmd
    without a shell. With `shell: true` it builds cmd.exe's command line by
    joining the arguments with single spaces and quoting none of them, so any
    argument carrying a space arrives as two — a checkout under "Program Files",
    a `--dir` beneath it, a release title. Quoting here keeps that contained to
    the one caller that needs it: everything else the scripts run (gh, git,
    cmake, ctest, curl, ISCC) is a real executable spawned shell-free, where the
    arguments reach it verbatim. Off Windows pnpm is an executable too and none
    of this applies.

    Same lesson as packaging/scripts/wrangler.ts, which avoids the shell
    outright for the same reason. */
export function pnpm(step: string, args: string[], options: { cwd?: string } = {}): void {
  const windows = process.platform === 'win32';
  run(step, 'pnpm', windows ? args.map(quoteForCmd) : args, { ...options, shell: windows });
}

/** cmd.exe quoting, for arguments this repo authors and a shell it cannot
    avoid. `/s` makes cmd strip only the outermost pair Node adds and pass the
    rest through, so an inner quoted argument survives to pnpm intact; anything
    cmd would otherwise split on or interpret goes inside quotes. */
function quoteForCmd(argument: string): string {
  return /[\s"&^|<>()]/.test(argument) ? `"${argument.replace(/"/g, '""')}"` : argument;
}

/** Run and capture stdout, '' on failure. For probes, never for build steps. */
export function capture(command: string, args: string[], options: RunOptions = {}): string {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    encoding: 'utf8',
    shell: options.shell ?? false,
    maxBuffer: 64 * 1024 * 1024,
  });
  return result.status === 0 ? (result.stdout ?? '') : '';
}

/** Exit code of a command whose failure is an answer, not an error ("that tag
    does not exist yet"). Output is discarded. */
export function probe(command: string, args: string[], options: RunOptions = {}): number {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    stdio: 'ignore',
    shell: options.shell ?? false,
  });
  return result.status ?? 1;
}

export function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** What is on the Vite dev port: 'free', Plectrify's 'vite', or 'foreign'.
    A bare TCP connect is not enough — anything can hold the port, and then the app
    renders the wrong UI, which reads as "the app is broken" rather than
    "wrong server". Verify both Vite's client module and the Plectrify
    application-name sentinel in the served index. fetch() resolves localhost
    the same dual-stack way the app's own navigation does, so Vite binding
    only the IPv6 loopback (which broke raw-socket probes) is a non-issue. */
export async function devServerStatus(): Promise<'free' | 'vite' | 'foreign'> {
  const probeUrl = async (path: string) => {
    try {
      const response = await fetch(`${DEV_SERVER_URL}${path}`, {
        signal: AbortSignal.timeout(5000),
      });
      return response.ok ? await response.text() : null;
    } catch {
      return null;
    }
  };

  const index = await probeUrl('/');
  if (index === null) return 'free';

  const vite = await probeUrl('/@vite/client');
  const sentinel = '<meta name="application-name" content="Plectrify" />';
  return vite !== null && index.includes(sentinel) ? 'vite' : 'foreign';
}

/** Every patch CMake applies to the fetched JUCE tree, declared once for both
    release scripts' provenance gates: the tree they publish as corresponding
    source must be exactly this and nothing more.

    `marker` is a string the patch introduces, so "is it applied?" is answered
    by reading the file rather than by trusting the configure step; `file` is
    which source it touches. Every patch appears on both platforms even though
    each fixes one OS — CMake applies them all everywhere and each is guarded
    internally, so there is one patched tree and one answer to what a binary
    was built from. */
export const JUCE_PATCHES = [
  {
    patch: 'cmake/juce-disable-webview2-zoom.patch',
    file: 'modules/juce_gui_extra/native/juce_WebBrowserComponent_windows.cpp',
    marker: 'PLECTRIFY_DISABLE_WEBVIEW2_ZOOM',
  },
  {
    patch: 'cmake/juce-vst3-no-mac-content-scale.patch',
    file: 'modules/juce_audio_processors/format_types/juce_VST3PluginFormat.cpp',
    marker: 'PLECTRIFY_NO_MAC_CONTENT_SCALE',
  },
  {
    patch: 'cmake/juce-vst3-scale-before-attach.patch',
    file: 'modules/juce_audio_processors/format_types/juce_VST3PluginFormat.cpp',
    marker: 'PLECTRIFY_SCALE_BEFORE_ATTACH',
  },
  {
    patch: 'cmake/juce-no-double-escape-url.patch',
    file: 'modules/juce_gui_extra/native/juce_WebBrowserComponent_mac.mm',
    marker: 'PLECTRIFY_NO_DOUBLE_ESCAPE_URL',
  },
  {
    patch: 'cmake/juce-graph-host-owned-bypass.patch',
    file: 'modules/juce_audio_processors_headless/processors/juce_AudioProcessorGraph.cpp',
    marker: 'PLECTRIFY_HOST_OWNED_BYPASS',
  },
  {
    patch: 'cmake/juce-linux-webkit-gpu.patch',
    file: 'modules/juce_gui_extra/native/juce_WebBrowserComponent_linux.cpp',
    marker: 'PLECTRIFY_WEBKIT_GPU',
  },
  {
    patch: 'cmake/juce-linux-webkit-render-device.patch',
    file: 'modules/juce_gui_extra/native/juce_WebBrowserComponent_linux.cpp',
    marker: 'PLECTRIFY_WEBKIT_RENDER_DEVICE',
  },
  {
    patch: 'cmake/juce-linux-webkit-persistent-cookies.patch',
    file: 'modules/juce_gui_extra/native/juce_WebBrowserComponent_linux.cpp',
    marker: 'PLECTRIFY_WEBKIT_PERSISTENT_COOKIES',
  },
  {
    patch: 'cmake/juce-linux-alsa-duplex-prefill.patch',
    file: 'modules/juce_audio_devices/native/juce_ALSA_linux.cpp',
    marker: 'PLECTRIFY_ALSA_DUPLEX_PREFILL',
  },
  {
    patch: 'cmake/juce-jack-buffer-size.patch',
    file: 'modules/juce_audio_devices/native/juce_JackAudio.cpp',
    marker: 'PLECTRIFY_JACK_BUFFER_SIZE',
  },
  {
    patch: 'cmake/juce-no-zero-block-spin.patch',
    file: 'modules/juce_audio_devices/audio_io/juce_AudioDeviceManager.cpp',
    marker: 'PLECTRIFY_NO_ZERO_BLOCK_SPIN',
  },
  {
    patch: 'cmake/juce-midi-input-connected-decl.patch',
    file: 'modules/juce_audio_devices/midi_io/juce_MidiDevices.h',
    marker: 'PLECTRIFY_MIDI_INPUT_IS_CONNECTED_DECL',
  },
  {
    patch: 'cmake/juce-midi-input-connected.patch',
    file: 'modules/juce_audio_devices/midi_io/juce_MidiDevices.cpp',
    marker: 'PLECTRIFY_MIDI_INPUT_IS_CONNECTED',
  },
  {
    patch: 'cmake/juce-linux-webkit-versioned-sonames.patch',
    file: 'modules/juce_gui_extra/native/juce_WebBrowserComponent_linux.cpp',
    marker: 'PLECTRIFY_WEBKIT_VERSIONED_SONAMES',
  },
  {
    patch: 'cmake/juce-vst2-speaker-arrangement-size.patch',
    file: 'modules/juce_audio_processors_headless/format_types/juce_VSTCommon.h',
    marker: 'PLECTRIFY_VST2_SPEAKER_ARRANGEMENT_SIZE',
  },
  {
    patch: 'cmake/juce-vst2-pin-properties-padding.patch',
    file: 'modules/juce_audio_processors_headless/format_types/juce_VSTPluginFormatImpl.h',
    marker: 'PLECTRIFY_VST2_PIN_PROPERTIES_PADDING',
  },
  {
    patch: 'cmake/juce-vst2-scale-before-open.patch',
    file: 'modules/juce_audio_processors/format_types/juce_VSTPluginFormat.cpp',
    marker: 'PLECTRIFY_VST2_SCALE_BEFORE_OPEN',
  },
  {
    patch: 'cmake/juce-vst2-midi-key-name-storage.patch',
    file: 'modules/juce_audio_processors_headless/format_types/juce_VSTPluginFormatImpl.h',
    marker: 'PLECTRIFY_VST2_MIDI_KEY_NAME_STORAGE',
  },
  {
    patch: 'cmake/juce-linux-webkit-utf8-ipc.patch',
    file: 'modules/juce_gui_extra/native/juce_WebBrowserComponent_linux.cpp',
    marker: 'PLECTRIFY_WEBKIT_UTF8_IPC',
  },
  {
    patch: 'cmake/juce-linux-webkit-clipboard.patch',
    file: 'modules/juce_gui_extra/native/juce_WebBrowserComponent_linux.cpp',
    marker: 'PLECTRIFY_WEBKIT_CLIPBOARD',
  },
  {
    patch: 'cmake/juce-linux-alsa-midi1-client.patch',
    file: 'modules/juce_audio_devices/native/juce_Midi_linux.cpp',
    marker: 'PLECTRIFY_ALSA_MIDI1_CLIENT',
  },
] as const;

/** The commit CMakeLists.txt pins a FetchContent dependency to, read out of
    that dependency's own FetchContent_Declare block. By name, because the file
    pins more than one (JUCE, and FST for the older plugin format): the first
    GIT_TAG in the file happens to be JUCE's today, and a gate reading "the
    first" would silently check the wrong tree the day the blocks move. */
export function pinnedDependencyCommit(name: string): string {
  const cmake = readFileSync(join(ROOT, 'CMakeLists.txt'), 'utf8');
  const block = new RegExp(`FetchContent_Declare\\(\\s*${name}\\b([\\s\\S]*?)\\n\\s*\\)`).exec(cmake);
  const match = block ? /GIT_TAG\s+([0-9a-fA-F]{40})/.exec(block[1]!) : null;
  if (!match) fail(`could not read the pinned ${name} commit from CMakeLists.txt.`);
  return match[1]!.toLowerCase();
}

/** The FST checkout the release was compiled against — FST being the
    header-only interface for the older single-file plugin format (see
    CMakeLists.txt) — verified the way the JUCE tree is: HEAD at the pin, and
    untouched, since no patch is applied to it. Returns null when the build
    was configured with PLECTRIFY_HOST_LEGACY_PLUGINS off, which is the
    format's withdrawal switch and leaves no FST tree to verify. */
export function fstCommitOf(buildDir: string): string | null {
  const cachePath = join(buildDir, 'CMakeCache.txt');
  const option = /^PLECTRIFY_HOST_LEGACY_PLUGINS:BOOL=(.*)$/m.exec(readFileSync(cachePath, 'utf8'))?.[1]?.trim();
  if (option === undefined) fail(`${cachePath} does not record PLECTRIFY_HOST_LEGACY_PLUGINS.`);
  if (!/^(ON|TRUE|YES|Y|1)$/i.test(option)) return null;

  const source = join(buildDir, '_deps', 'fst-src');
  if (!existsSync(join(source, 'fst', 'fst.h'))) fail(`configured FST source was not found at ${source}.`);
  const pin = pinnedDependencyCommit('FST');
  const commit = capture('git', ['-C', source, 'rev-parse', 'HEAD']).trim().toLowerCase();
  if (commit !== pin) fail(`expected FST commit ${pin}, but the release build used '${commit}'.`);
  if (capture('git', ['-C', source, 'status', '--porcelain']).trim() !== '') {
    fail('the FST checkout contains changes or untracked files; refusing to publish ambiguous corresponding source.');
  }
  return commit;
}

/** What `git diff --name-only` must report for the patched JUCE tree, and
    nothing else — the sorted, *distinct* files JUCE_PATCHES touches.

    Distinct because two patches can land in the same source, as the VST3 pair
    do: they are separate fixes with separate markers, but git names a changed
    file once however many patches reached it. */
export const JUCE_PATCHED_FILES = [...new Set(JUCE_PATCHES.map(({ file }) => file))].sort();

/** Every CTest target, declared once for the two dev-loop scripts and the two
    release scripts.

    All four must build all of them before running ctest: a target that is not
    built is not skipped, it is run as whatever stale binary the tree still has
    — or, on a fresh tree, reported "Not Run" and failed. Declared here because
    it drifted the moment it was written out four times. */
export const TEST_TARGETS = [
  'PlectrifyTests',
  'PlectrifyRackTests',
  'PlectrifyLooperTests',
  'PlectrifyCatalogueTests',
  'PlectrifyBackupTests',
  'PlectrifyNamStateTests',
  'PlectrifyTone3000AuthTests',
  'PlectrifyTone3000LibraryTests',
  'PlectrifyMetronomeTests',
  'PlectrifyStandbyTests',
  'PlectrifyAudioSetupTests',
  'PlectrifyNoiseGateTests',
  'PlectrifyPluginBinaryTests',
  'PlectrifyPluginScanWorkerTests',
  'PlectrifyStaleScanEntriesTests',
  'PlectrifyPluginThumbnailTests',
  'PlectrifyBackgroundTests',
  'PlectrifyUpdateManifestTests',
] as const;

/** A plugin Plectrify ships inside the installer rather than offers for download
    (packaging/bundled-plugins.json). */
export interface BundledPlugin {
  id: string;
  name: string;
  version: string;
  licenseId: string;
  licenseUrl: string;
  projectUrl: string;
  sourceUrl: string;
  builtFromSource?: boolean;
  /** The .vst3 the archive is expected to contain, checked after extraction. */
  bundleName: string;
  assets: Record<string, { url: string; sha256: string; downloadBytes?: number }>;
}

function readBundledPlugins(): BundledPlugin[] {
  const path = join(ROOT, 'packaging', 'bundled-plugins.json');
  return (JSON.parse(readFileSync(path, 'utf8')) as { plugins?: BundledPlugin[] }).plugins ?? [];
}

/** The shipped plugins that have no build for a platform yet. The dev loop asks
    this so it can say what is missing and carry on, where a release must refuse
    (see bundledPluginsFor). Linux is the case it exists for: Neural Amp
    Modeler's iPlug2 source has no Linux VST3 target. */
export function bundledPluginsMissingFor(platformSlug: string): BundledPlugin[] {
  return readBundledPlugins().filter((plugin) => !plugin.assets?.[platformSlug]?.url);
}

/** The shipped-plugin manifest, for the platform a release is being built on.

    Both release scripts read this rather than the catalogue: these are not
    packages any more (nothing offers, installs or uninstalls them) — they are
    part of the application, and the only thing either script needs is a pinned
    URL and hash to stage from. */
export function bundledPluginsFor(
  platformSlug: string,
  /** Ids the caller stages some other way (Linux builds Neural Amp Modeler
      in-tree) or has already decided to do without. */
  exclude: readonly string[] = [],
): (BundledPlugin & {
  asset: { url: string; sha256: string; downloadBytes?: number };
})[] {
  const wanted = readBundledPlugins().filter((plugin) => !exclude.includes(plugin.id));
  return wanted.map((plugin) => {
    const asset = plugin.assets?.[platformSlug];
    // A shipped plugin with no build for this platform is not a smaller
    // release, it is a broken one: the app assumes it is there. Refuse rather
    // than produce an installer that looks complete.
    if (!asset?.url || !asset.sha256)
      fail(`${plugin.id} has no ${platformSlug} asset in packaging/bundled-plugins.json.`);
    return { ...plugin, asset };
  });
}

/** Download and verify the shipped plugins' archives for a platform, returning
    each with the local path of its (hash-checked) archive.

    Shared by the release scripts and the dev loops on purpose: a Debug tree has
    no installer to stage from, so without this a developer's machine has no
    Neural Amp Modeler at all — and since it left the catalogue there is no
    longer a panel to install it from either. Staging the same pinned archive
    the installer uses is what makes the dev loop match a shipped install.

    Extraction is left to the caller: the two platforms need different tools
    (tar.exe on Windows; ditto on macOS, which preserves the permission bits and
    symlinks a signed bundle cannot survive without). */
export function fetchBundledPluginArchives(
  platformSlug: string,
  exclude: readonly string[] = [],
): {
  plugin: ReturnType<typeof bundledPluginsFor>[number];
  archive: string;
}[] {
  const plugins = bundledPluginsFor(platformSlug, exclude);
  if (plugins.length === 0) return [];

  const cacheRoot = join(ROOT, '.release-cache');
  mkdirSync(cacheRoot, { recursive: true });

  return plugins.map((plugin) => {
    const archive = join(cacheRoot, `${plugin.id}-${plugin.version}-${platformSlug}.zip`);

    if (!existsSync(archive)) {
      console.log(`==> Downloading ${plugin.name} ${plugin.version}`);
      run('download plugin', 'curl', ['-fsSL', '-o', archive, plugin.asset.url]);
    }

    const actual = sha256File(archive);
    if (actual !== plugin.asset.sha256.toLowerCase()) {
      // Never silently re-fetch: the pin is what makes a downloaded binary
      // equivalent to one we built, and a mismatch is the case it exists for.
      rmSync(archive, { force: true });
      fail(
        `SHA-256 mismatch for ${plugin.name}. Expected ${plugin.asset.sha256}, got ${actual}. ` +
          'The cached copy has been discarded; if the build legitimately changed, update ' +
          'packaging/bundled-plugins.json.',
      );
    }

    return { plugin, archive };
  });
}
