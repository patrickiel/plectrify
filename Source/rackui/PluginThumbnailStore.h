#pragma once

#include <JuceHeader.h>

#include <array>
#include <optional>
#include <vector>

/**
    The pictures the module drawer shows beside a plugin's name (issue #26):
    a capture of the plugin's own editor, taken the first time it is opened,
    or an image the user chose for a plugin that cannot be captured.

    One directory, `plugin-thumbnails/` under the per-user data root, holding
    per plugin `<key>.jpg` and `<key>.json`, the latter naming the plugin the
    picture belongs to and its size, plus the drawer's smaller copies
    `<key>.h<height>.jpg` (see `copyHeights`). There is deliberately **no
    index** — the standalone and every plugin instance in a DAW share this folder, and a
    shared index is a file two writers lose each other's entries in. Listing
    reads the directory, as the patch list does; every write goes through a
    temporary file and a swap.

    Entries are keyed by the plugin's identity (name + format, the page's
    `pluginIdentityKey`), never by its file path: a plugin moved or updated
    into another folder is the same plugin and keeps its picture.

    Not in backups (`writeArchive` names its sources, and a capture can be
    taken again), removed by a reset (a fresh installation has none).

    Message thread only; nothing here is called from audio.
*/
class PluginThumbnailStore
{
public:
    explicit PluginThumbnailStore (juce::File directory);

    struct Entry
    {
        juce::String name;
        juce::String format;   ///< "vst3" or "legacy", as the page names it
        juce::File image;
        int width = 0, height = 0;   ///< from the sidecar; 0 when it predates sizes
    };

    /** Every stored picture, in no particular order. Entries whose image is
        missing, or whose sidecar does not parse, are skipped. */
    std::vector<Entry> list() const;

    /** A stored picture: its file, its size, and the drawer's smaller copies
        of it, shortest first. The page is sent addresses of these files, which
        the web view serves (`servedPrefix`), never their bytes. */
    struct Picture
    {
        juce::File image;
        int width = 0, height = 0;
        std::vector<std::pair<int, juce::File>> copies;
    };

    /** A listed picture with its size and copies. What is missing — a picture
        stored before sizes and copies were kept, or a write left half-way — is
        made from the picture and written now. Nothing when it is unreadable. */
    std::optional<Picture> load (const Entry& entry);

    bool has (const juce::String& name, const juce::String& format) const;

    /** Scales the picture to fit `maxWidth`×`maxHeight` and writes it as a
        JPEG with its copies, replacing whatever this plugin had. Nothing when
        the write failed. */
    std::optional<Picture> store (const juce::String& name, const juce::String& format,
                                  const juce::Image& picture);

    /** True when this plugin had a picture and it is gone now. */
    bool remove (const juce::String& name, const juce::String& format);

    // --- The batch's crash guard -------------------------------------------
    // Capturing every plugin opens editors the user never opened, and one may
    // take the process down. Before each, its identity is written to a marker
    // (`capturing.marker`); after it, the marker goes. A marker found at the
    // next launch names the plugin that was open when the app died, and it
    // joins `crashed.list`, which later batches skip. A capture the user asks
    // for by hand, of a plugin on that list, takes it off again on success.

    struct Identity
    {
        juce::String name, format;
    };

    void markCapturing (const juce::String& name, const juce::String& format);
    void clearCapturing();

    /** Moves a leftover marker onto the crash list. Returns the plugin it
        named, if there was one. Call once, at startup. */
    std::optional<Identity> adoptLeftoverMarker();

    std::vector<Identity> crashedPlugins() const;
    bool hasCrashed (const juce::String& name, const juce::String& format) const;
    void forgetCrashed (const juce::String& name, const juce::String& format);

    // --- Pure rules, pinned by Plectrify.PluginThumbnails ---------------------

    /** The stored size: sharp at 2x in the hover preview and on the drawer's
        largest tiles, and ~25–50 KB as JPEG. */
    static constexpr int maxWidth = 600;
    static constexpr int maxHeight = 400;

    /** The heights of the drawer's copies. A browser decodes a picture at its
        own size however small it is drawn — with 300 plugins the 600×400
        pictures alone held about 200 MB — so each drawer tile shows the
        shortest copy at least as tall as the device pixels it covers: the chip
        and the medium tile at 1× and 2×, the large tile at 1× and 2×, the
        extra-large tile at 1×. Past 256 it shows the picture itself. Copies are
        made here rather than in the page, where decoding and re-encoding each
        picture held memory and stalled scrolling. */
    static constexpr std::array<int, 4> copyHeights { 48, 96, 160, 256 };

    /** Where the web view serves these files (`provideUiResource`). */
    static constexpr const char* servedPrefix = "plugin-thumbnails/";

    /** Whether a file name is one the store writes — a picture or one of its
        copies, nothing else — and so may be served to the page. */
    static bool isServedName (const juce::String& fileName);

    /** The base name both files share: the format, then a stable hash of the
        name, so no plugin name ever has to be a legal or short file name. */
    static juce::String fileStemFor (const juce::String& name, const juce::String& format);

    /** The one format names the page knows; anything but "legacy" is VST3,
        as everywhere else a document omits it. */
    static juce::String normaliseFormat (const juce::String& format);

    /** Fits `width`×`height` inside the bounds, keeping the aspect ratio and
        never enlarging. Both sides stay at least 1. */
    static juce::Rectangle<int> fitWithin (int width, int height, int boundsWidth, int boundsHeight);

    /** Whether a capture shows nothing worth keeping: an editor that had not
        painted yet, a GPU surface that read back black, a window that was
        covered by a single-coloured one. A picture is blank when nearly every
        sampled pixel is within a small distance of its most common colour —
        a real plugin face has knobs, labels and edges well past that. */
    static bool looksBlank (const juce::Image& picture);

private:
    juce::File directory;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (PluginThumbnailStore)
};
