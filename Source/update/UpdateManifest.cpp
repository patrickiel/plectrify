#include "UpdateManifest.h"

namespace plectrify::update
{

const UpdateTarget* currentTarget() noexcept
{
   #if JUCE_WINDOWS
    return &windowsTarget;
   #elif JUCE_MAC
    return &macosTarget;
   #else
    return nullptr;
   #endif
}

std::optional<std::array<int, 3>> parseVersion (const juce::String& value)
{
    auto text = value.trim();

    if (text.startsWithIgnoreCase ("v"))
        text = text.substring (1);

    juce::StringArray parts;
    parts.addTokens (text, ".", {});

    if (parts.size() != 3)
        return std::nullopt;

    std::array<int, 3> result {};

    for (int i = 0; i < 3; ++i)
    {
        const auto& part = parts[i];

        if (part.isEmpty() || ! part.containsOnly ("0123456789"))
            return std::nullopt;

        result[(size_t) i] = part.getIntValue();
    }

    return result;
}

bool isNewerVersion (const juce::String& candidate, const juce::String& current)
{
    const auto a = parseVersion (candidate);
    const auto b = parseVersion (current);

    if (! a || ! b)
        return false;

    for (size_t i = 0; i < 3; ++i)
        if ((*a)[i] != (*b)[i])
            return (*a)[i] > (*b)[i];

    return false;
}

bool isPlausibleInstallerName (const juce::String& name, const juce::String& suffix)
{
    if (name.isEmpty() || name.length() > 128 || suffix.isEmpty())
        return false;

    if (! name.endsWithIgnoreCase (suffix) || name.length() == suffix.length() || name.startsWithChar ('.'))
        return false;

    static const juce::String allowed ("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-");
    return name.containsOnly (allowed);
}

std::optional<ReleaseManifest> parseReleaseManifest (const juce::var& document, const UpdateTarget& target)
{
    if (! document.isObject())
        return std::nullopt;

    if (document["platform"].toString() != target.platform)
        return std::nullopt;

    ReleaseManifest manifest;
    manifest.version   = document["version"].toString().trim();
    manifest.installer = document["installer"].toString().trim();
    manifest.sha256    = document["sha256"].toString().trim().toLowerCase();

    if (! parseVersion (manifest.version) || manifest.version.startsWithIgnoreCase ("v"))
        return std::nullopt;

    if (! isPlausibleInstallerName (manifest.installer, target.installerSuffix))
        return std::nullopt;

    if (manifest.sha256.length() != 64 || ! manifest.sha256.containsOnly ("0123456789abcdef"))
        return std::nullopt;

    return manifest;
}

juce::String latestAssetUrl (const juce::String& assetName)
{
   #if JUCE_DEBUG
    // A Debug build can be pointed at a directory of one's own — a local
    // server holding a hand-written manifest beside an installer
    // built from the working tree — which is the only way to exercise the
    // whole run, handshake included, against a build that has not shipped.
    // Compile-time gated like PLECTRIFY_CATALOGUE_FILE: a shipped binary has
    // no such override, so nothing can redirect its downloads.
    const auto override = juce::SystemStats::getEnvironmentVariable ("PLECTRIFY_UPDATE_BASE_URL", {});

    if (override.isNotEmpty())
        return override.endsWithChar ('/') ? override + assetName : override + "/" + assetName;
   #endif

    return "https://github.com/" + juce::String (repositorySlug) + "/releases/latest/download/" + assetName;
}

juce::String installerArguments (const juce::File& logFile)
{
    return "/SILENT /NORESTART /NOCANCEL /NOCLOSEAPPLICATIONS /PLECTRIFYRELAUNCH=1 /LOG=\""
           + logFile.getFullPathName() + "\"";
}

juce::String macInstallScript()
{
    // Absolute paths throughout: root's PATH under `do shell script` is not
    // something to rely on. Kept free of single quotes, though nothing needs
    // that — the script reaches the shell through `quoted form of`.
    return
        "pkg=\"$1\"; sha=\"$2\"; pid=\"$3\"; uid=\"$4\"; app=\"$5\"\n"
        "i=0\n"
        "while kill -0 \"$pid\" 2>/dev/null && [ \"$i\" -lt 120 ]; do /bin/sleep 0.5; i=$((i + 1)); done\n"
        "work=$(/usr/bin/mktemp -d /tmp/plectrify-update.XXXXXX) && {\n"
        "  if /bin/cp -X \"$pkg\" \"$work/update.pkg\" &&\n"
        "     [ \"$(/usr/bin/shasum -a 256 \"$work/update.pkg\" | /usr/bin/cut -d \" \" -f 1)\" = \"$sha\" ]; then\n"
        "    /usr/sbin/installer -pkg \"$work/update.pkg\" -target /\n"
        "  fi\n"
        "  /bin/rm -rf \"$work\"\n"
        "}\n"
        "/bin/launchctl asuser \"$uid\" /usr/bin/sudo -u \"#$uid\" /usr/bin/open \"$app\"\n";
}

juce::StringArray macInstallCommand (const juce::File& pkg, const juce::String& sha256,
                                     const juce::String& version, int appProcessId, int userId)
{
    // `>/dev/null 2>&1 &`: `do shell script` returns once the shell's output
    // is closed, so with both redirected and the job backgrounded osascript
    // exits the moment the password is accepted, rather than when the
    // installation ends.
    return {
        "/usr/bin/osascript",
        "-e", "on run argv",
        "-e", "do shell script \"/bin/sh -c \" & quoted form of (item 1 of argv) & \" plectrify-update \""
              " & quoted form of (item 2 of argv) & \" \" & quoted form of (item 3 of argv)"
              " & \" \" & quoted form of (item 4 of argv) & \" \" & quoted form of (item 5 of argv)"
              " & \" \" & quoted form of (item 6 of argv) & \" >/dev/null 2>&1 &\""
              " with prompt (item 7 of argv) with administrator privileges",
        "-e", "end run",
        macInstallScript(),
        pkg.getFullPathName(),
        sha256,
        juce::String (appProcessId),
        juce::String (userId),
        macApplicationPath,
        "Plectrify wants to install version " + version + "."
    };
}

bool macPromptWasDeclined (const juce::String& osascriptOutput)
{
    return osascriptOutput.contains ("(-128)");
}

// --- Linux -------------------------------------------------------------------

juce::String linuxInstallScript()
{
    return juce::String (
        "set -u\n"
        "dir=$1\n"
        ": > \"$dir/") + linuxAuthorisedMarker + "\"\n"
        "exec > \"$dir/" + linuxLogName + "\" 2>&1\n"
        "export DEBIAN_FRONTEND=noninteractive\n"
        "before=$(dpkg-query -W -f='${Version}' plectrify 2>/dev/null || true)\n"
        "apt-get update -o DPkg::Lock::Timeout=120"
            " -o Dir::Etc::sourcelist=" + linuxSourcesFile +
            " -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0 || exit 91\n"
        "apt-get install -y --only-upgrade -o DPkg::Lock::Timeout=120"
            " -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold"
            " plectrify || exit 92\n"
        "after=$(dpkg-query -W -f='${Version}' plectrify 2>/dev/null || true)\n"
        "[ \"$before\" != \"$after\" ] || exit 93\n"
        "exit 0\n";
}

juce::StringArray linuxInstallCommand (const juce::File& workDirectory)
{
    return { linuxPkexecPath, "/bin/sh", "-c", linuxInstallScript(), "plectrify-update",
             workDirectory.getFullPathName() };
}

juce::String linuxOutcome (int exitCode)
{
    switch (exitCode)
    {
        case 0:   return {};
        case 126: return "cancelled";
        case 127: return "denied";
        case 91:  return "aptUpdate";
        case 92:  return "apt";
        case 93:  return "notNewer";
        default:  return "launch";
    }
}

} // namespace plectrify::update
