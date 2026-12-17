#pragma once

#include <JuceHeader.h>

#include <functional>
#include <map>
#include <set>
#include <vector>

/*
    Known-list entries a scan replaced but could not remove (issue #94).

    A plugin file rebuilt in place under a different class ID scans to a new
    entry, and KnownPluginList::addType replaces only an entry with the same
    file *and* ID — so the old one stays. It is a ghost: the loader cannot find
    that ID in the file any more, so it never loads, and its stale file time
    makes the file rescan on every scan. pruneMissingPlugins cannot catch it,
    because the file is still there.

    The rule. addType overwrites every entry a scan finds again with the
    description just read, carrying the file's current time; an entry it does
    not find keeps the time it was recorded with. So once one of a file's
    entries is up to date and another of the same format is not, the scan that
    refreshed the first did not find the second — that entry is the ghost.
    A scan that crashed, timed out or was blacklisted refreshes nothing, and a
    file changed since its last scan has every entry out of date; in both
    cases nothing is removed and the list stays as it was.

    Pure apart from `needsRescanning` (the format's own file-time test, a stat
    per call — asked only of files holding more than one entry), so the
    Plectrify.StaleScanEntries test drives it against a real KnownPluginList.
    Any thread: KnownPluginList locks its own types.
*/
namespace plectrify::scanentries
{
/** Removes from `list` every entry of `formatName` for one of `scannedFiles`
    that a scan of that file did not find again, by the rule above. Returns
    true if anything was removed. */
inline bool removeEntriesNotFoundAgain (
    juce::KnownPluginList& list,
    const juce::String& formatName,
    const juce::StringArray& scannedFiles,
    const std::function<bool (const juce::PluginDescription&)>& needsRescanning)
{
    const std::set<juce::String> scanned (scannedFiles.begin(), scannedFiles.end());
    std::map<juce::String, std::vector<juce::PluginDescription>> byFile;

    for (const auto& type : list.getTypes()) // a copy; the loop below mutates the list
        if (type.pluginFormatName == formatName && scanned.count (type.fileOrIdentifier) > 0)
            byFile[type.fileOrIdentifier].push_back (type);

    bool removedAny = false;

    for (const auto& [file, entries] : byFile)
    {
        if (entries.size() < 2)
            continue; // a ghost always has the entry that replaced it beside it

        std::vector<bool> stale;
        bool anyCurrent = false;
        for (const auto& entry : entries)
        {
            stale.push_back (needsRescanning (entry));
            anyCurrent = anyCurrent || ! stale.back();
        }

        if (! anyCurrent)
            continue; // not rescanned since it changed, or the rescan failed

        for (size_t i = 0; i < entries.size(); ++i)
        {
            if (stale[i])
            {
                list.removeType (entries[i]);
                removedAny = true;
            }
        }
    }

    return removedAny;
}
} // namespace plectrify::scanentries
