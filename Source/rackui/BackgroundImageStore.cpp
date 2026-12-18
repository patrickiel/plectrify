#include "BackgroundImageStore.h"

#include <algorithm>
#include <cstring>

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

int BackgroundImageStore::exifOrientation (const void* data, size_t size)
{
    const auto* bytes = static_cast<const juce::uint8*> (data);
    if (size < 4 || bytes[0] != 0xff || bytes[1] != 0xd8)
        return 1;   // not a JPEG

    // Walk the segments to the APP1 that starts "Exif\0\0"; image data (SOS)
    // means there is none.
    for (size_t pos = 2; pos + 4 <= size && bytes[pos] == 0xff;)
    {
        const auto marker = bytes[pos + 1];
        const size_t length = ((size_t) bytes[pos + 2] << 8) | bytes[pos + 3];
        if (marker == 0xda || length < 2 || pos + 2 + length > size)
            return 1;

        if (marker == 0xe1 && length >= 16 && std::memcmp (bytes + pos + 4, "Exif\0\0", 6) == 0)
        {
            // A TIFF header: byte order, 42, then the offset of the first IFD.
            const auto* tiff = bytes + pos + 10;
            const size_t tiffSize = length - 8;
            const bool little = tiff[0] == 'I';
            const auto read = [&] (size_t at, int count) -> juce::uint32
            {
                juce::uint32 value = 0;
                for (int i = 0; i < count; ++i)
                    value |= (juce::uint32) tiff[at + (size_t) i] << (8 * (little ? i : count - 1 - i));
                return value;
            };

            const size_t ifd = read (4, 4);
            if (ifd + 2 > tiffSize)
                return 1;
            const auto entries = read (ifd, 2);
            for (juce::uint32 i = 0; i < entries && ifd + 2 + 12 * (i + 1) <= tiffSize; ++i)
            {
                const size_t entry = ifd + 2 + 12 * i;
                if (read (entry, 2) == 0x0112)
                {
                    const auto orientation = (int) read (entry + 8, 2);
                    return orientation >= 1 && orientation <= 8 ? orientation : 1;
                }
            }
            return 1;
        }
        pos += 2 + length;
    }
    return 1;
}

juce::Image BackgroundImageStore::applyOrientation (const juce::Image& picture, int orientation)
{
    if (orientation <= 1 || orientation > 8 || ! picture.isValid())
        return picture;

    // Where a stored pixel goes, per EXIF orientation: 2–4 flip and turn half
    // way, 5–8 also swap width and height.
    const float w = (float) picture.getWidth(), h = (float) picture.getHeight();
    const juce::AffineTransform transforms[] = {
        {},
        {},
        { -1, 0, w, 0, 1, 0 },    // 2: mirrored
        { -1, 0, w, 0, -1, h },   // 3: upside down
        { 1, 0, 0, 0, -1, h },    // 4: mirrored upside down
        { 0, 1, 0, 1, 0, 0 },     // 5: transposed
        { 0, -1, h, 1, 0, 0 },    // 6: turned a quarter clockwise
        { 0, -1, h, -1, 0, w },   // 7: transversed
        { 0, 1, 0, -1, 0, w },    // 8: turned a quarter anticlockwise
    };

    const bool swaps = orientation >= 5;
    juce::Image upright (picture.getFormat(),
                         swaps ? picture.getHeight() : picture.getWidth(),
                         swaps ? picture.getWidth() : picture.getHeight(),
                         true);
    {
        // Scoped: a context may only flush its drawing when it goes.
        juce::Graphics g (upright);
        g.drawImageTransformed (picture, transforms[orientation]);
    }
    return upright;
}

bool BackgroundImageStore::writeJpeg (const juce::Image& image, const juce::File& target, float quality)
{
    // Encoded in memory first: JUCE's JPEG writer cannot report a failed write
    // to a file. Then through a temporary and a swap, checked, so a full disk
    // never leaves a truncated picture behind the rack.
    juce::MemoryOutputStream encoded;
    juce::JPEGImageFormat jpeg;
    jpeg.setQuality (quality);
    if (! jpeg.writeImageToStream (image, encoded) || encoded.getDataSize() == 0)
        return false;

    juce::TemporaryFile temporary (target);
    {
        juce::FileOutputStream out (temporary.getFile());
        if (out.failedToOpen() || ! out.write (encoded.getData(), encoded.getDataSize()))
            return false;
        out.flush();
        if (out.getStatus().failed())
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
