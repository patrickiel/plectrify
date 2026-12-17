#include <JuceHeader.h>

#include "StaleScanEntries.h"

#include <iostream>
#include <map>

/*
    The rule that drops a plugin's ghost entry after its file was rebuilt in
    place under a new class ID (issue #94), against a real KnownPluginList.
    A file's "current time" is a map the test owns, standing in for the
    format's stat of the file, so no plugin binary is involved.
*/

namespace
{
using plectrify::scanentries::removeEntriesNotFoundAgain;

int failures = 0;

void check (bool condition, const juce::String& what)
{
    if (! condition)
    {
        ++failures;
        std::cerr << "FAIL " << what << "\n";
    }
}

const juce::Time oldTime (2026, 0, 1, 12, 0);
const juce::Time newTime (2026, 5, 1, 12, 0);

juce::PluginDescription entry (const juce::String& file, int uniqueId, juce::Time fileTime,
                               const juce::String& format = "VST3")
{
    juce::PluginDescription d;
    d.name = juce::File::createFileWithoutCheckingPath (file).getFileNameWithoutExtension();
    d.pluginFormatName = format;
    d.fileOrIdentifier = file;
    d.uniqueId = uniqueId;
    d.lastFileModTime = fileTime;
    return d;
}

struct Disk
{
    std::map<juce::String, juce::Time> times;

    bool needsRescanning (const juce::PluginDescription& d) const
    {
        const auto it = times.find (d.fileOrIdentifier);
        return it == times.end() || it->second != d.lastFileModTime;
    }

    std::function<bool (const juce::PluginDescription&)> rule() const
    {
        return [this] (const juce::PluginDescription& d) { return needsRescanning (d); };
    }
};

bool has (const juce::KnownPluginList& list, const juce::String& file, int uniqueId)
{
    for (const auto& t : list.getTypes())
        if (t.fileOrIdentifier == file && t.uniqueId == uniqueId)
            return true;
    return false;
}

const juce::String amp = "/plugins/Amp.vst3";
const juce::String drive = "/plugins/Drive.vst3";

void testGhostIsRemoved()
{
    // The issue's case: rebuilt with a new manufacturer code, rescanned.
    Disk disk { { { amp, newTime } } };
    juce::KnownPluginList list;
    list.addType (entry (amp, 1, oldTime));
    list.addType (entry (amp, 2, newTime));

    check (removeEntriesNotFoundAgain (list, "VST3", { amp }, disk.rule()), "reports the removal");
    check (! has (list, amp, 1), "the entry the rescan did not find again is gone");
    check (has (list, amp, 2), "the entry the rescan found stays");
    check (list.getNumTypes() == 1, "nothing else is touched");
}

void testShellKeepsEveryFoundType()
{
    // One file, several plugins, all found again: nothing is a ghost.
    Disk disk { { { amp, newTime } } };
    juce::KnownPluginList list;
    list.addType (entry (amp, 1, newTime));
    list.addType (entry (amp, 2, newTime));
    list.addType (entry (amp, 3, newTime));

    check (! removeEntriesNotFoundAgain (list, "VST3", { amp }, disk.rule()), "a shell rescan removes nothing");
    check (list.getNumTypes() == 3, "every type of a shell stays");

    // A shell that lost one of its plugins in the rebuild drops exactly that one.
    list.addType (entry (amp, 4, oldTime));
    removeEntriesNotFoundAgain (list, "VST3", { amp }, disk.rule());
    check (list.getNumTypes() == 3 && ! has (list, amp, 4), "a shell's dropped plugin goes, the rest stay");
}

void testFailedScanLeavesTheList()
{
    // The file changed and its rescan crashed, timed out or was blacklisted:
    // nothing was refreshed, so every entry is out of date and all stay.
    Disk disk { { { amp, newTime } } };
    juce::KnownPluginList list;
    list.addType (entry (amp, 1, oldTime));
    list.addType (entry (amp, 2, juce::Time (2026, 0, 2, 12, 0)));

    check (! removeEntriesNotFoundAgain (list, "VST3", { amp }, disk.rule()), "a failed rescan removes nothing");
    check (list.getNumTypes() == 2, "both entries survive a failed rescan");
}

void testOnlyScannedFilesAndThisFormat()
{
    Disk disk { { { amp, newTime }, { drive, newTime } } };
    juce::KnownPluginList list;
    list.addType (entry (drive, 1, oldTime));
    list.addType (entry (drive, 2, newTime));
    list.addType (entry (amp, 7, oldTime, "VST"));
    list.addType (entry (amp, 8, newTime, "VST"));

    check (! removeEntriesNotFoundAgain (list, "VST3", { amp }, disk.rule()),
           "a file this scan was not given, and another format's entries, are left alone");
    check (list.getNumTypes() == 4, "nothing removed outside the scan");

    // The same file under each format is two separate questions.
    list.addType (entry (amp, 9, oldTime));
    list.addType (entry (amp, 10, newTime));
    removeEntriesNotFoundAgain (list, "VST3", { amp }, disk.rule());
    check (! has (list, amp, 9) && has (list, amp, 10), "the VST3 ghost goes");
    check (has (list, amp, 7) && has (list, amp, 8), "the other format's entries for that file stay");
}

void testSingleEntryIsNeverAsked()
{
    // A lone entry cannot be a ghost, and asking would cost a stat per plugin.
    juce::KnownPluginList list;
    list.addType (entry (amp, 1, oldTime));
    int asked = 0;
    removeEntriesNotFoundAgain (list, "VST3", { amp }, [&asked] (const juce::PluginDescription&)
    {
        ++asked;
        return true;
    });
    check (asked == 0, "a file with one entry is not stat'ed");
    check (list.getNumTypes() == 1, "a lone out-of-date entry stays");
}
} // namespace

int main()
{
    testGhostIsRemoved();
    testShellKeepsEveryFoundType();
    testFailedScanLeavesTheList();
    testOnlyScannedFilesAndThisFormat();
    testSingleEntryIsNeverAsked();

    if (failures == 0)
        std::cout << "StaleScanEntries tests passed\n";

    return failures == 0 ? 0 : 1;
}
