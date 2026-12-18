#pragma once

#include <JuceHeader.h>

#include <optional>
#include <vector>

/**
    The user's own pictures behind the rack (issue #92). The built-in ones ship
    inside the UI bundle and never reach here; this is only what *Choose
    image…* adds.

    One directory, `backgrounds/` under the per-user data root, holding per
    image `<id>.jpg` (the picture, scaled down to `maxEdge` on its long side)
    and `<id>.preview.jpg` (a 16:9 crop the Settings picker draws, so the
    picker never decodes a full-size image to show a thumbnail). The id is
    random; there is no index and no sidecar — listing reads the directory, as
    `PluginThumbnailStore` does, because the standalone and every plugin
    instance in a DAW share this folder.

    The page is never sent bytes or paths: the web view serves these files
    under `servedPrefix`, and only names `isServedName` accepts, so the route
    reaches nothing else in the data root.

    In backups (an image the user chose cannot be taken again — the original
    may be gone), removed by a reset.

    Message thread only.
*/
class BackgroundImageStore
{
public:
    explicit BackgroundImageStore (juce::File directory);

    struct Entry
    {
        juce::String id;
        juce::File image, preview;
    };

    /** Every stored image, oldest first, so the picker keeps the order in which
        they were added. An image whose preview is missing gets one made now. */
    std::vector<Entry> list() const;

    /** Scales `picture` to fit `maxEdge` and writes it with its preview. Nothing
        when the picture is empty or the write failed. */
    std::optional<Entry> store (const juce::Image& picture);

    /** True when the image existed and both its files are gone now. */
    bool remove (const juce::String& id);

    // --- Pure rules, pinned by Plectrify.BackgroundImages --------------------

    /** Long-edge cap: sharp on a 1440p workspace, a few hundred KB as JPEG. */
    static constexpr int maxEdge = 2560;
    static constexpr int previewWidth = 480;
    static constexpr int previewHeight = 270;

    static constexpr const char* servedPrefix = "backgrounds/";

    /** An id this store mints: 16 lower-case hex digits. */
    static bool isValidId (const juce::String& id);

    /** `<id>.jpg` or `<id>.preview.jpg`, for a valid id, and nothing else. */
    static bool isServedName (const juce::String& fileName);

    /** Scales `width`×`height` so the long edge is at most `edge`, keeping the
        aspect ratio and never enlarging. Both sides stay at least 1. */
    static juce::Rectangle<int> fitLongEdge (int width, int height, int edge);

    /** The centred crop of a `width`×`height` image with the preview's aspect
        ratio — what the picker's 16:9 tile shows of it. */
    static juce::Rectangle<int> previewCrop (int width, int height);

    /** The EXIF orientation (1–8) of a JPEG's bytes, or 1 when it carries none.
        A phone stores a portrait photo's pixels sideways and says so here;
        JUCE's decoder does not read it. */
    static int exifOrientation (const void* data, size_t size);

    /** `picture` turned upright for an EXIF orientation. */
    static juce::Image applyOrientation (const juce::Image& picture, int orientation);

private:
    static bool writeJpeg (const juce::Image& image, const juce::File& target, float quality);
    static bool writePreview (const juce::Image& image, const juce::File& target);

    juce::File directory;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (BackgroundImageStore)
};
