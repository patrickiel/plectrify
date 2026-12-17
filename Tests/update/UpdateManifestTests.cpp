#include <JuceHeader.h>

#include "UpdateManifest.h"

#include <iostream>

/*
    The rules behind installing an update from inside the app. Everything here
    authorises either a download or an elevated process, so each is pinned
    against the manifest shapes scripts/release.windows.ts and
    scripts/release.macos.ts actually write and against the ways a manifest
    could be wrong. Both platforms' rules run on every OS.
*/

namespace
{
    int failures = 0;

    void expect (bool condition, const char* what)
    {
        if (! condition)
        {
            ++failures;
            std::cerr << "FAIL " << what << "\n";
        }
    }

    void expectEquals (const juce::String& actual, const juce::String& expected, const char* what)
    {
        if (actual != expected)
        {
            ++failures;
            std::cerr << "FAIL " << what << " — got \"" << actual << "\", expected \""
                      << expected << "\"\n";
        }
    }

    using namespace plectrify::update;

    const juce::String goodHash = "baae25392e5299b49e50b812ac67561a356ae94ab6e1829b705194570ef30dc2";

    juce::var manifestWith (const juce::String& version, const juce::String& platform,
                            const juce::String& installer, const juce::String& sha256)
    {
        auto* object = new juce::DynamicObject();
        object->setProperty ("product", "Plectrify");
        object->setProperty ("version", version);
        object->setProperty ("platform", platform);
        object->setProperty ("installer", installer);
        object->setProperty ("sha256", sha256);
        object->setProperty ("signed", false);
        return juce::var (object);
    }

    void testVersions()
    {
        expect (parseVersion ("0.1.8").has_value(), "MAJOR.MINOR.PATCH parses");
        expect (parseVersion ("v0.1.8").has_value(), "a leading v (the release tags) parses");
        expect (! parseVersion ("dev").has_value(), "the mock's 'dev' does not parse");
        expect (! parseVersion ("0.2.0-rc1").has_value(), "a pre-release suffix does not parse");
        expect (! parseVersion ("0.1").has_value(), "two parts do not parse");
        expect (! parseVersion ("").has_value(), "the empty string does not parse");

        expect (isNewerVersion ("0.1.9", "0.1.8"), "a later patch is newer");
        expect (isNewerVersion ("0.10.0", "0.9.0"), "compared numerically, not as strings");
        expect (! isNewerVersion ("0.1.8", "0.1.8"), "the same version is not newer");
        expect (! isNewerVersion ("0.1.7", "0.1.8"), "an older version is not newer");
        expect (! isNewerVersion ("0.1.9", "dev"), "nothing is newer than a version that cannot be compared");
    }

    void testInstallerNames()
    {
        expect (isPlausibleInstallerName ("Plectrify-win-x64-setup.exe", ".exe"), "the shipped Windows name passes");
        expect (isPlausibleInstallerName ("Plectrify-macos-arm64.pkg", ".pkg"), "the shipped macOS name passes");
        expect (! isPlausibleInstallerName ("Plectrify-macos-arm64.pkg", ".exe"), "a .pkg is not a Windows installer");
        expect (! isPlausibleInstallerName ("Plectrify-win-x64-setup.exe", ".pkg"), "an .exe is not a macOS installer");
        expect (! isPlausibleInstallerName ("setup", ".exe"), "no .exe suffix is refused");
        expect (! isPlausibleInstallerName (".pkg", ".pkg"), "the bare suffix is refused");
        expect (! isPlausibleInstallerName ("..\\evil.exe", ".exe"), "a parent-directory hop is refused");
        expect (! isPlausibleInstallerName ("sub/evil.pkg", ".pkg"), "a path separator is refused");
        expect (! isPlausibleInstallerName (".hidden.exe", ".exe"), "a leading dot is refused");
        expect (! isPlausibleInstallerName ("with space.exe", ".exe"), "a space is refused");
        expect (! isPlausibleInstallerName ("", ".exe"), "an empty name is refused");
        expect (! isPlausibleInstallerName ("Plectrify.exe", ""), "an empty suffix accepts nothing");
    }

    void testManifest()
    {
        const auto good = parseReleaseManifest (
            manifestWith ("0.1.8", "windows-x64", "Plectrify-win-x64-setup.exe", goodHash.toUpperCase()),
            windowsTarget);
        expect (good.has_value(), "the release pipeline's own manifest is accepted");

        if (good)
        {
            expectEquals (good->version, "0.1.8", "the version is read");
            expectEquals (good->installer, "Plectrify-win-x64-setup.exe", "the installer name is read");
            expectEquals (good->sha256, goodHash, "the hash is lower-cased, as juce::SHA256 prints it");
        }

        const auto mac = parseReleaseManifest (
            manifestWith ("0.1.8", "macos-arm64", "Plectrify-macos-arm64.pkg", goodHash), macosTarget);
        expect (mac.has_value(), "the macOS release pipeline's manifest is accepted");

        if (mac)
            expectEquals (mac->installer, "Plectrify-macos-arm64.pkg", "the pkg name is read");

        expect (! parseReleaseManifest (manifestWith ("0.1.8", "macos-arm64", "Plectrify.exe", goodHash),
                                        windowsTarget).has_value(),
                "another platform's manifest is refused");
        expect (! parseReleaseManifest (manifestWith ("0.1.8", "windows-x64", "Plectrify-win-x64-setup.exe", goodHash),
                                        macosTarget).has_value(),
                "the Windows manifest is refused on macOS");
        expect (! parseReleaseManifest (manifestWith ("0.1.8", "macos-arm64", "Plectrify.exe", goodHash),
                                        macosTarget).has_value(),
                "a macOS manifest naming an .exe is refused");
        expect (! parseReleaseManifest (manifestWith ("0.1.8", "linux-x64", "plectrify.deb", goodHash),
                                        macosTarget).has_value(),
                "the Linux manifest is refused");
        expect (! parseReleaseManifest (manifestWith ("v0.1.8", "windows-x64", "Plectrify.exe", goodHash),
                                        windowsTarget).has_value(),
                "the manifest's version carries no v");
        expect (! parseReleaseManifest (manifestWith ("nightly", "windows-x64", "Plectrify.exe", goodHash),
                                        windowsTarget).has_value(),
                "an unparseable version is refused");
        expect (! parseReleaseManifest (manifestWith ("0.1.8", "windows-x64", "../Plectrify.exe", goodHash),
                                        windowsTarget).has_value(),
                "an installer name that is a path is refused");
        expect (! parseReleaseManifest (manifestWith ("0.1.8", "windows-x64", "Plectrify.exe", "abc"),
                                        windowsTarget).has_value(),
                "a short hash is refused");
        expect (! parseReleaseManifest (manifestWith ("0.1.8", "windows-x64", "Plectrify.exe",
                                                      "zz" + goodHash.substring (2)),
                                        windowsTarget).has_value(),
                "a non-hex hash is refused");
        expect (! parseReleaseManifest (juce::var ("not an object"), windowsTarget).has_value(), "a non-object is refused");
        expect (! parseReleaseManifest (juce::var(), macosTarget).has_value(), "void is refused");

        // Compared by what the target says, not by address: what matters is
        // which manifest is fetched.
       #if JUCE_WINDOWS
        expect (currentTarget() != nullptr && juce::String (currentTarget()->platform) == windowsTarget.platform,
                "Windows updates from the Windows manifest");
       #elif JUCE_MAC
        expect (currentTarget() != nullptr && juce::String (currentTarget()->platform) == macosTarget.platform,
                "macOS updates from the macOS manifest");
       #else
        expect (currentTarget() == nullptr, "Linux has no in-app update (APT owns it)");
       #endif
    }

    void testUrlsAndArguments()
    {
        expectEquals (latestAssetUrl ("release-manifest.json"),
                      "https://github.com/60cycle/plectrify/releases/latest/download/release-manifest.json",
                      "assets come from the newest promoted release");

        const auto args = installerArguments (juce::File::getCurrentWorkingDirectory().getChildFile ("install.log"));
        expect (args.contains ("/SILENT"), "silent, with the progress window");
        expect (! args.contains ("/VERYSILENT"), "but not very silent");
        expect (args.contains ("/NOCLOSEAPPLICATIONS"), "Setup never closes another program");
        expect (! args.contains ("/SUPPRESSMSGBOXES"), "an error is shown, not answered with Abort");
        expect (args.contains ("/PLECTRIFYRELAUNCH=1"), "the installer is told the app launched it");
        expect (args.contains ("/LOG=\""), "the log path is quoted (it can contain spaces)");

        expectEquals (latestAssetUrl (macosTarget.manifestFileName),
                      "https://github.com/60cycle/plectrify/releases/latest/download/release-manifest-macos.json",
                      "the macOS manifest is the one its release job uploads");
    }

    void testMacCommand()
    {
        const juce::File pkg ("/Users/Some One/Library/Caches/Plectrify/updates/Plectrify-macos-arm64.pkg");
        const auto command = macInstallCommand (pkg, goodHash, "0.1.9", 4242, 501);

        expectEquals (command[0], "/usr/bin/osascript", "the prompt is osascript's, by absolute path");

        expect (command.contains ("on run argv"), "the values reach the script as argv");
        expect (command.joinIntoString (" ").contains ("with administrator privileges"), "the job runs as root");
        expect (command.joinIntoString (" ").contains (">/dev/null 2>&1 &"),
                "the job is backgrounded with its output closed, so osascript returns at once");

        const int firstArgument = command.indexOf ("end run") + 1;
        expect (firstArgument > 0, "the arguments follow the script");
        expectEquals (command[firstArgument], macInstallScript(), "argv 1 is the root script");
        expectEquals (command[firstArgument + 1], pkg.getFullPathName(), "argv 2 is the pkg, unquoted (osascript quotes it)");
        expectEquals (command[firstArgument + 2], goodHash, "argv 3 is the pinned hash");
        expectEquals (command[firstArgument + 3], "4242", "argv 4 is the app's process id");
        expectEquals (command[firstArgument + 4], "501", "argv 5 is the user's uid");
        expectEquals (command[firstArgument + 5], "/Applications/Plectrify.app", "argv 6 is the bundle to reopen");
        expect (command[firstArgument + 6].contains ("0.1.9"), "the prompt names the version");
        expectEquals (juce::String (command.size()), juce::String (firstArgument + 7), "nothing else is passed");

        // The AppleScript is fixed text: every value travels as an argument.
        for (int i = 0; i < firstArgument; ++i)
            expect (! command[i].contains (pkg.getFullPathName()) && ! command[i].contains (goodHash),
                    "no value is spliced into the AppleScript");

        const auto root = macInstallScript();
        expect (root.contains ("/bin/cp -X"), "the pkg is copied without its extended attributes");
        expect (root.contains ("/usr/bin/mktemp -d /tmp/"), "into a fresh root-owned directory");
        expect (root.contains ("/usr/bin/shasum -a 256"), "and the copy is hashed again before it is installed");
        expect (root.contains ("/usr/sbin/installer -pkg \"$work/update.pkg\" -target /"), "the copy is what installs");
        expect (root.contains ("kill -0 \"$pid\""), "the job waits for the app to be gone");
        expect (root.contains ("launchctl asuser \"$uid\" /usr/bin/sudo -u \"#$uid\" /usr/bin/open"),
                "the new version is reopened as the user, never as root");
        expect (! root.contains ("'"), "the script carries no single quote");

        expect (macPromptWasDeclined ("0:96: execution error: User canceled. (-128)\n"), "a declined prompt is recognised");
        expect (! macPromptWasDeclined ("0:96: execution error: The command exited with a non-zero status. (1)\n"),
                "any other failure is not a decline");
        expect (! macPromptWasDeclined (""), "silence is not a decline");
    }

    void testLinuxCommand()
    {
        const juce::File work ("/tmp/plectrify-update-Ab12Cd");
        const auto command = linuxInstallCommand (work);

        expectEquals (command[0], "/usr/bin/pkexec", "polkit asks for the password");
        expectEquals (command[1], "/bin/sh", "the job is a shell script");
        expectEquals (command[2], "-c", "given as text");
        expectEquals (command[3], linuxInstallScript(), "the script is fixed text");
        expectEquals (command[5], work.getFullPathName(), "the work directory is $1");
        expectEquals (juce::String (command.size()), "6", "nothing else is passed");
        expect (! command[3].contains (work.getFullPathName()), "no value is spliced into the script");

        const auto root = linuxInstallScript();
        expect (root.indexOf ("authorised") < root.indexOf ("apt-get"), "the marker is written before apt runs");
        expect (root.contains ("Dir::Etc::sourcelist=/etc/apt/sources.list.d/plectrify.sources"),
                "only Plectrify's source is refreshed");
        expect (root.contains ("Dir::Etc::sourceparts=-"), "every other source is left out of the refresh");
        expect (root.contains ("--only-upgrade") && root.contains (" plectrify || exit 92"),
                "only the plectrify package is upgraded");
        expect (root.contains ("DPkg::Lock::Timeout="), "a held dpkg lock is waited for");
        expect (! root.contains ("apt-get upgrade") && ! root.contains ("dist-upgrade"),
                "the system as a whole is never upgraded");

        expectEquals (linuxOutcome (0), "", "exit 0 is success");
        expectEquals (linuxOutcome (126), "cancelled", "a dismissed dialog goes back to the offer");
        expectEquals (linuxOutcome (127), "denied", "a refused authorisation is its own error");
        expectEquals (linuxOutcome (91), "aptUpdate", "the refresh failing");
        expectEquals (linuxOutcome (92), "apt", "the upgrade failing");
        expectEquals (linuxOutcome (93), "notNewer", "nothing newer installed");
        expectEquals (linuxOutcome (1), "launch", "anything else");
    }
}

int main()
{
    testVersions();
    testInstallerNames();
    testManifest();
    testUrlsAndArguments();
    testMacCommand();
    testLinuxCommand();

    if (failures == 0)
        std::cout << "UpdateManifest tests passed\n";

    return failures;
}
