#pragma once

#include <JuceHeader.h>

#include <array>
#include <optional>

/**
    The pure rules behind installing a Plectrify update from inside the app.

    Nothing here touches the network, the disk or a process: these functions
    read a release manifest, compare versions and build the two URLs and the
    installer's command line, so every decision that authorises a download or
    an elevated process can be pinned in Plectrify.UpdateManifest (ctest) with
    no release server in the loop. UpdateInstaller is what acts on them.

    The manifest is the `release-manifest.json` scripts/release.windows.ts
    uploads beside the installer (`release-manifest-macos.json` from
    scripts/release.macos.ts, same shape): one JSON object naming the version,
    the platform slug, the installer's file name and its SHA-256. Both it and
    the installer are fetched from `/releases/latest/download/`, the same
    prefix the site's download buttons use, so promoting a release
    (RELEASING.md) is what moves the in-app update too — never a pre-release.

    Windows and macOS install their own updates from a release manifest. Linux
    updates through APT: it has no target and never downloads anything here,
    and its one-click install is the `apt-get` run in the Linux section below.
*/
namespace plectrify::update
{

/** The repository every URL here points into. */
constexpr const char* repositorySlug = "60cycle/plectrify";

/** Which release assets one platform updates itself from. */
struct UpdateTarget
{
    const char* platform;          ///< the slug the manifest must record; any other is refused
    const char* manifestFileName;  ///< the manifest's asset name on the release
    const char* installerSuffix;   ///< the only extension the installer may carry
};

/** The Windows manifest carries no platform suffix (the mac and Linux jobs
    write release-manifest-macos.json / -linux.json beside it). `inline` so
    there is one object per target rather than one per translation unit — a
    plain namespace-scope constexpr has internal linkage, and the address
    currentTarget() returns would match no other file's copy. */
inline constexpr UpdateTarget windowsTarget { "windows-x64", "release-manifest.json", ".exe" };
inline constexpr UpdateTarget macosTarget   { "macos-arm64", "release-manifest-macos.json", ".pkg" };

/** This build's target, or nullptr where the app does not install its own
    updates (Linux, whose .deb installs an APT source instead). */
const UpdateTarget* currentTarget() noexcept;

/** What the manifest says about the release it describes. */
struct ReleaseManifest
{
    juce::String version;     ///< MAJOR.MINOR.PATCH, no leading `v`
    juce::String installer;   ///< a bare file name ending in the target's suffix
    juce::String sha256;      ///< 64 lower-case hex characters
};

/** The three numeric parts of `MAJOR.MINOR.PATCH` (an optional leading `v`
    is accepted, since the release tags carry one), or nothing for anything
    else. Strict on purpose, and the twin of parseVersion in
    ui/src/features/info/updateCheck.ts: what cannot be compared is not news. */
std::optional<std::array<int, 3>> parseVersion (const juce::String& value);

/** True only when both sides parse and `candidate` is strictly newer than
    `current`, compared part by part. */
bool isNewerVersion (const juce::String& candidate, const juce::String& current);

/** True for a name that can only ever be a file beside its parent — letters,
    digits, `.`, `_` and `-`, ending in `suffix` (`.exe`, `.pkg`), no
    separators and no leading dot. The manifest arrives over the network and
    this name becomes a path the app writes to, so anything else is refused
    outright. */
bool isPlausibleInstallerName (const juce::String& name, const juce::String& suffix);

/** Reads a parsed manifest document. Nothing is returned unless the platform
    is the target's, the version parses, the installer name passes
    isPlausibleInstallerName for the target's suffix and the hash is 64 hex
    characters (returned lower-cased, which is how juce::SHA256 prints). */
std::optional<ReleaseManifest> parseReleaseManifest (const juce::var& document, const UpdateTarget& target);

/** `https://github.com/<repo>/releases/latest/download/<name>` — the asset
    of the newest promoted release, for the manifest and the installer alike.
    Built from the validated name, never taken from the manifest itself. */
juce::String latestAssetUrl (const juce::String& assetName);

/** The arguments the installer is started with when the app runs it.

    `/SILENT` rather than `/VERYSILENT`: no wizard pages, but the progress
    window stays, and it is the one thing on screen between this app closing
    and the new one opening. `/NORESTART` because the Visual C++ redistributable
    may ask for one. `/NOCANCEL` because a half-replaced installation is worse
    than a finished one. `/NOCLOSEAPPLICATIONS` so Setup never closes another
    program on the user's behalf — in silent mode Restart Manager would do so
    without asking, and the program would be their DAW. No `/SUPPRESSMSGBOXES`:
    it answers a file-in-use box with Abort, leaving no app on screen and no
    word why. `/PLECTRIFYRELAUNCH=1` is what packaging/windows/Plectrify.iss
    reads to wait for this process and relaunch the new one; `/LOG` names a
    file beside the download for when something goes wrong anyway. */
juce::String installerArguments (const juce::File& logFile);

// --- macOS -------------------------------------------------------------------

/** The bundle the macOS pkg installs (BundleIsRelocatable is false in
    scripts/release.macos.ts), and so the one reopened once it has. */
constexpr const char* macApplicationPath = "/Applications/Plectrify.app";

/** What runs as root once the user has typed their password, detached from
    the app so that the app can quit under it. Its positional parameters are
    the downloaded pkg, the SHA-256 the manifest pinned, the app's process id,
    the user's uid and the bundle to reopen. In order:

    - waits (at most a minute) for the app to be gone, so the reopen at the
      end starts the new bundle instead of activating the old process;
    - copies the pkg into a fresh root-owned directory under /tmp with
      `cp -X` (no extended attributes, so no quarantine either) and hashes
      the copy again: the download sits in a folder the user's every process
      can write, and this is the copy root actually installs;
    - runs `installer -pkg … -target /`, which logs to /var/log/install.log
      and makes no Gatekeeper assessment;
    - reopens the bundle as the user (`launchctl asuser` + `sudo -u #uid`),
      whether the install succeeded or not — a failed one leaves the old
      version in place, which offers the update again, and either way the
      player is not left with no app. Never as root: an elevated Plectrify
      would own what it writes into the data root, the twin of Windows'
      `runasoriginaluser`. */
juce::String macInstallScript();

/** The osascript command line that asks for the administrator password and,
    once given, starts macInstallScript() in the background as root. The
    values travel as osascript arguments and reach the shell through
    AppleScript's `quoted form of`, so no path or prompt is ever spliced into
    a script. osascript exits 0 the moment the script is started, and
    non-zero when the prompt is declined (see macPromptWasDeclined) — the
    whole handshake, with no mutex: the prompt is ours here, not the
    installer's. */
juce::StringArray macInstallCommand (const juce::File& pkg, const juce::String& sha256,
                                     const juce::String& version, int appProcessId, int userId);

/** True when osascript's output reports the password prompt was cancelled
    (AppleScript's userCanceledErr, -128) — the user's "not now", which goes
    back to the offer rather than to an error. */
bool macPromptWasDeclined (const juce::String& osascriptOutput);

// --- Linux -------------------------------------------------------------------

/** What the .deb installs (scripts/release.linux.ts): the executable, and the
    APT source the package carries for its own updates. The one-click install
    is offered only when both are where the package puts them, so a dev build
    or a tarball copy never asks for a password it cannot use. */
constexpr const char* linuxApplicationPath = "/opt/plectrify/Plectrify";
constexpr const char* linuxSourcesFile     = "/etc/apt/sources.list.d/plectrify.sources";
/** polkit's own launcher: its password dialog is the desktop's, the twin of
    the macOS administrator prompt. */
constexpr const char* linuxPkexecPath      = "/usr/bin/pkexec";

/** The marker and log file names the root job writes into its directory. */
constexpr const char* linuxAuthorisedMarker = "authorised";
constexpr const char* linuxLogName          = "apt.log";

/** Passed to the relaunched process, which waits for this one to be gone
    before it starts (Main.cpp), exactly as a reset's relaunch does. */
inline const char* const linuxRelaunchFlag = "--plectrify-after-update";

/** What runs as root once polkit has the password. Its one positional
    parameter is a directory the app created private to the user (mkdtemp,
    0700), so nothing another account owns is ever written through as root.
    In order:

    - touches `authorised` there, which is how the app learns the prompt is
      behind it (pkexec says nothing until the whole job has exited);
    - sends everything else to `apt.log` there;
    - refreshes **Plectrify's source alone** (`Dir::Etc::sourcelist` pointed
      at linuxSourcesFile, the parts directory switched off), so the click
      does not wait on — or fail because of — every other repository;
    - upgrades the `plectrify` package and nothing else (`--only-upgrade`,
      noninteractive, keeping changed conffiles), waiting up to two minutes
      for a dpkg lock held by unattended-upgrades or Software Updater;
    - compares the installed version before and after, so an APT index that
      has not caught up with the release yet is "nothing newer" rather than a
      success that relaunches the same version.

    Exit codes are its contract with linuxOutcome(): 91 the refresh failed,
    92 the upgrade failed, 93 nothing newer was installed. */
juce::String linuxInstallScript();

/** `pkexec /bin/sh -c <script> plectrify-update <dir>` — the script is an
    argument, never assembled from values, and the directory is its `$1`. */
juce::StringArray linuxInstallCommand (const juce::File& workDirectory);

/** Reads pkexec's exit code (which is the script's, once authorised) as one
    of the page's tokens: empty for success; `cancelled` for a dismissed
    password dialog (pkexec's 126), which goes back to the offer; `denied` for
    a refused authorisation (127); `aptUpdate`, `apt` and `notNewer` for the
    script's own codes; `launch` for anything else. */
juce::String linuxOutcome (int exitCode);

} // namespace plectrify::update
