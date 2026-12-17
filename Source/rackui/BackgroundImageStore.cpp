#include "BackgroundImageStore.h"

#include <algorithm>

BackgroundImageStore::BackgroundImageStore (juce::File dir) : directory (std::move (dir)) {}

std::vector<BackgroundImageStore::Entry> BackgroundImageStore::list() const
{
    std::vector<Entry> entries;
    if (! directory.isDirectory())
        return entries;

    auto files = directory.findChildFiles (juce::File::findFiles, false, "*.jpg");
    std::sort (files.begin(), files.end(), [] (const juce::File& a, const juce::File& b)
    {
        const auto ta = a.getCreationTime(), tb = b.getCreationTime();
        return ta != tb ? ta < tb : a.getFileName() < b.getFileName();
    });

    for (const auto& file : files)
    {
        const auto id = file.getFileNameWithoutExtension();
        if (! isValidId (id))
            continue;   // a preview, or something that is not ours

        Entry entry { id, file, directory.getChildFile (id + ".preview.jpg") };
        if (! entry.preview.existsAsFile())
        {
            const auto picture = juce::ImageFileFormat::loadFrom (file);
            if (! picture.isValid() || ! writePreview (picture, entry.preview))
                entry.preview = entry.image;   // the picker draws the full image instead
        }
        entries.push_back (std::move (entry));
    }
    return entries;
}

std::optional<BackgroundImageStore::Entry> BackgroundImageStore::store (const juce::Image& picture)
{
    if (! picture.isValid() || ! directory.createDirectory())
        return std::nullopt;

    juce::String id;
    do
        id = juce::String::toHexString ((juce::int64) juce::Random::getSystemRandom().nextInt64())
                 .paddedLeft ('0', 16).substring (0, 16).toLowerCase();
    while (directory.getChildFile (id + ".jpg").exists());

    const auto size = fitLongEdge (picture.getWidth(), picture.getHeight(), maxEdge);
    const auto scaled = size.getWidth() == picture.getWidth() && size.getHeight() == picture.getHeight()
                            ? picture
                            : picture.rescaled (size.getWidth(), size.getHeight(), juce::Graphics::highResamplingQuality);

    Entry entry { id, directory.getChildFile (id + ".jpg"), directory.getChildFile (id + ".preview.jpg") };
    // The preview first: a listing that finds the picture without it makes one,
    // but a preview with no picture is never listed at all.
    if (! writePreview (scaled, entry.preview) || ! writeJpeg (scaled, entry.image, 0.88f))
    {
        entry.preview.deleteFile();
        entry.image.deleteFile();
        return std::nullopt;
    }
    return entry;
}

bool BackgroundImageStore::remove (const juce::String& id)
{
    if (! isValidId (id))
        return false;
    const auto image = directory.getChildFile (id + ".jpg");
    const bool existed = image.existsAsFile();
    image.deleteFile();
    directory.getChildFile (id + ".preview.jpg").deleteFile();
    return existed && ! image.exists();
}

bool BackgroundImageStore::isValidId (const juce::String& id)
{
    return id.length() == 16 && id.containsOnly ("0123456789abcdef");
}

bool BackgroundImageStore::isServedName (const juce::String& fileName)
{
    if (fileName.endsWith (".preview.jpg"))
        return isValidId (fileName.dropLastCharacters (12));
    if (fileName.endsWith (".jpg"))
        return isValidId (fileName.dropLastCharacters (4));
    return false;
}

juce::Rectangle<int> BackgroundImageStore::fitLongEdge (int width, int height, int edge)
{
    width = juce::jmax (1, width);
    height = juce::jmax (1, height);
    const auto longest = juce::jmax (width, height);
    if (longest <= edge)
        return { width, height };
    const double scale = (double) edge / longest;
    return { juce::jmax (1, juce::roundToInt (width * scale)), juce::jmax (1, juce::roundToInt (height * scale)) };
}

juce::Rectangle<int> BackgroundImageStore::previewCrop (int width, int height)
{
    width = juce::jmax (1, width);
    height = juce::jmax (1, height);
    const double target = (double) previewWidth / previewHeight;
    if ((double) width / height > target)
    {
        const int w = juce::jmax (1, juce::roundToInt (height * target));
        return { (width - w) / 2, 0, w, height };
    }
    const int h = juce::jmax (1, juce::roundToInt (width / target));
    return { 0, (height - h) / 2, width, h };
}

bool BackgroundImageStore::writeJpeg (const juce::Image& image, const juce::File& target, float quality)
{
    // Through a temporary and a swap, so a full disk never leaves a truncated
    // picture behind the rack.
    juce::TemporaryFile temporary (target);
    {
        juce::FileOutputStream out (temporary.getFile());
        if (out.failedToOpen())
            return false;
        juce::JPEGImageFormat jpeg;
        jpeg.setQuality (quality);
        if (! jpeg.writeImageToStream (image, out))
            return false;
    }
    return temporary.overwriteTargetFileWithTemporary();
}

bool BackgroundImageStore::writePreview (const juce::Image& image, const juce::File& target)
{
    const auto crop = previewCrop (image.getWidth(), image.getHeight());
    const auto preview = image.getClippedImage (crop).rescaled (previewWidth, previewHeight,
                                                                juce::Graphics::highResamplingQuality);
    return writeJpeg (preview, target, 0.85f);
}
