#include "PluginThumbnailStore.h"

#include <map>

namespace
{
    /** What a transparent pixel is flattened onto: JPEG has no alpha, and the
        drawer's chips are dark in both themes' image wells. */
    const juce::Colour flattenBackground { 0xff1c1c1f };

    juce::File sidecarFor (const juce::File& directory, const juce::String& stem)
    {
        return directory.getChildFile (stem + ".json");
    }

    juce::File imageFor (const juce::File& directory, const juce::String& stem)
    {
        return directory.getChildFile (stem + ".jpg");
    }

    /** Writes through a temporary beside the target, so a reader (another
        Plectrify on the same data root) never sees half a file. */
    bool writeAtomically (const juce::File& target, const void* data, size_t size)
    {
        juce::TemporaryFile temp (target);
        {
            auto out = temp.getFile().createOutputStream();
            if (out == nullptr || ! out->write (data, size))
                return false;
            out->flush();
            if (out->getStatus().failed())
                return false;
        }
        return temp.overwriteTargetFileWithTemporary();
    }

    /** Halves until within 2x of the target, then one high-quality pass: a
        single resample from a 2000-pixel editor to 480 aliases visibly. */
    juce::Image scaleDown (juce::Image picture, juce::Rectangle<int> target)
    {
        while (picture.getWidth() >= target.getWidth() * 2 && picture.getHeight() >= target.getHeight() * 2)
            picture = picture.rescaled (picture.getWidth() / 2, picture.getHeight() / 2,
                                        juce::Graphics::highResamplingQuality);

        if (picture.getWidth() != target.getWidth() || picture.getHeight() != target.getHeight())
            picture = picture.rescaled (target.getWidth(), target.getHeight(),
                                        juce::Graphics::highResamplingQuality);
        return picture;
    }
}

PluginThumbnailStore::PluginThumbnailStore (juce::File dir)
    : directory (std::move (dir))
{
}

juce::String PluginThumbnailStore::normaliseFormat (const juce::String& format)
{
    return format == "legacy" ? "legacy" : "vst3";
}

juce::String PluginThumbnailStore::fileStemFor (const juce::String& name, const juce::String& format)
{
    // hashCode64 is a fixed arithmetic over the characters, so the stem is the
    // same on every run and every machine. Padded so every stem is as long.
    return normaliseFormat (format) + "-"
           + juce::String::toHexString ((juce::int64) name.hashCode64()).paddedLeft ('0', 16);
}

juce::Rectangle<int> PluginThumbnailStore::fitWithin (int width, int height, int boundsWidth, int boundsHeight)
{
    if (width <= 0 || height <= 0)
        return { 1, 1 };

    const double scale = juce::jmin (1.0, juce::jmin ((double) boundsWidth / width,
                                                      (double) boundsHeight / height));
    return { juce::jmax (1, juce::roundToInt (width * scale)),
             juce::jmax (1, juce::roundToInt (height * scale)) };
}

bool PluginThumbnailStore::looksBlank (const juce::Image& picture)
{
    if (! picture.isValid() || picture.getWidth() < 8 || picture.getHeight() < 8)
        return true;

    // A grid of samples rather than every pixel: an editor capture is a few
    // million pixels and this runs on the message thread.
    constexpr int grid = 48;
    const juce::Image::BitmapData pixels (picture, juce::Image::BitmapData::readOnly);

    std::vector<juce::uint32> samples;
    samples.reserve ((size_t) grid * grid);
    for (int gy = 0; gy < grid; ++gy)
        for (int gx = 0; gx < grid; ++gx)
        {
            const int x = (int) (((double) gx + 0.5) * picture.getWidth() / grid);
            const int y = (int) (((double) gy + 0.5) * picture.getHeight() / grid);
            const auto c = pixels.getPixelColour (x, y);
            // Four bits a channel: a gradient or JPEG noise across one flat
            // panel stays one colour, a knob does not.
            samples.push_back (((juce::uint32) (c.getRed() >> 4) << 8)
                               | ((juce::uint32) (c.getGreen() >> 4) << 4)
                               | (juce::uint32) (c.getBlue() >> 4));
        }

    std::map<juce::uint32, int> counts;
    for (auto s : samples)
        ++counts[s];

    juce::uint32 dominant = 0;
    int best = -1;
    for (const auto& [colour, count] : counts)
        if (count > best)
        {
            best = count;
            dominant = colour;
        }

    const auto near = [dominant] (juce::uint32 s)
    {
        for (int shift : { 8, 4, 0 })
        {
            const int a = (int) ((s >> shift) & 0xf);
            const int b = (int) ((dominant >> shift) & 0xf);
            if (std::abs (a - b) > 1)
                return false;
        }
        return true;
    };

    int close = 0;
    for (auto s : samples)
        if (near (s))
            ++close;

    return (double) close / (double) samples.size() >= 0.985;
}

std::vector<PluginThumbnailStore::Entry> PluginThumbnailStore::list() const
{
    std::vector<Entry> entries;
    for (const auto& sidecar : directory.findChildFiles (juce::File::findFiles, false, "*.json"))
    {
        const auto parsed = juce::JSON::parse (sidecar.loadFileAsString());
        const auto name = parsed.getProperty ("name", {}).toString();
        if (name.isEmpty())
            continue;

        const auto format = normaliseFormat (parsed.getProperty ("format", {}).toString());
        const auto image = sidecar.withFileExtension ("jpg");
        if (! image.existsAsFile())
            continue;

        // A sidecar renamed by hand, or one an older stem rule wrote, still
        // names its plugin; only the stem this build would choose is trusted,
        // so one plugin can never answer to two pictures.
        if (sidecar.getFileNameWithoutExtension() != fileStemFor (name, format))
            continue;

        entries.push_back ({ name, format, image });
    }
    return entries;
}

bool PluginThumbnailStore::has (const juce::String& name, const juce::String& format) const
{
    const auto stem = fileStemFor (name, format);
    return imageFor (directory, stem).existsAsFile() && sidecarFor (directory, stem).existsAsFile();
}

std::optional<juce::String> PluginThumbnailStore::store (const juce::String& name, const juce::String& format,
                                                         const juce::Image& picture)
{
    if (name.isEmpty() || ! picture.isValid())
        return std::nullopt;

    if (! directory.createDirectory())
        return std::nullopt;

    const auto size = fitWithin (picture.getWidth(), picture.getHeight(), maxWidth, maxHeight);
    auto scaled = scaleDown (picture.convertedToFormat (juce::Image::ARGB), size);

    juce::Image flat (juce::Image::RGB, scaled.getWidth(), scaled.getHeight(), false);
    {
        juce::Graphics g (flat);
        g.fillAll (flattenBackground);
        g.drawImageAt (scaled, 0, 0);
    }

    juce::MemoryOutputStream jpeg;
    juce::JPEGImageFormat writer;
    writer.setQuality (0.85f);
    if (! writer.writeImageToStream (flat, jpeg))
        return std::nullopt;

    const auto stem = fileStemFor (name, format);
    const auto imageFile = imageFor (directory, stem);
    if (! writeAtomically (imageFile, jpeg.getData(), jpeg.getDataSize()))
        return std::nullopt;

    auto* meta = new juce::DynamicObject();
    meta->setProperty ("name", name);
    meta->setProperty ("format", normaliseFormat (format));
    const auto json = juce::JSON::toString (juce::var (meta));
    if (! writeAtomically (sidecarFor (directory, stem), json.toRawUTF8(), json.getNumBytesAsUTF8()))
    {
        imageFile.deleteFile();
        return std::nullopt;
    }

    return "data:image/jpeg;base64," + juce::Base64::toBase64 (jpeg.getData(), jpeg.getDataSize());
}

bool PluginThumbnailStore::remove (const juce::String& name, const juce::String& format)
{
    const auto stem = fileStemFor (name, format);
    const auto image = imageFor (directory, stem);
    const auto sidecar = sidecarFor (directory, stem);
    const bool existed = image.existsAsFile() || sidecar.existsAsFile();

    // The sidecar first: without it the image is never listed, so a failure
    // between the two still reads as removed.
    sidecar.deleteFile();
    image.deleteFile();
    return existed && ! sidecar.existsAsFile();
}

juce::String PluginThumbnailStore::dataUrlFor (const juce::File& image)
{
    juce::MemoryBlock bytes;
    if (! image.loadFileAsData (bytes) || bytes.isEmpty())
        return {};
    return "data:image/jpeg;base64," + juce::Base64::toBase64 (bytes.getData(), bytes.getSize());
}

// ---------------------------------------------------------------------------
// The batch's crash guard
// ---------------------------------------------------------------------------
namespace
{
    juce::var identityToVar (const juce::String& name, const juce::String& format)
    {
        auto* o = new juce::DynamicObject();
        o->setProperty ("name", name);
        o->setProperty ("format", PluginThumbnailStore::normaliseFormat (format));
        return juce::var (o);
    }
}

void PluginThumbnailStore::markCapturing (const juce::String& name, const juce::String& format)
{
    if (! directory.createDirectory())
        return;

    const auto json = juce::JSON::toString (identityToVar (name, format));
    // Written straight through rather than swapped: what matters is that it is
    // on disk before the plugin's editor runs, and a torn marker still names
    // nobody, which is the safe reading.
    directory.getChildFile ("capturing.marker").replaceWithText (json);
}

void PluginThumbnailStore::clearCapturing()
{
    directory.getChildFile ("capturing.marker").deleteFile();
}

std::optional<PluginThumbnailStore::Identity> PluginThumbnailStore::adoptLeftoverMarker()
{
    const auto marker = directory.getChildFile ("capturing.marker");
    if (! marker.existsAsFile())
        return std::nullopt;

    const auto parsed = juce::JSON::parse (marker.loadFileAsString());
    marker.deleteFile();

    const auto name = parsed.getProperty ("name", {}).toString();
    if (name.isEmpty())
        return std::nullopt;

    const Identity who { name, normaliseFormat (parsed.getProperty ("format", {}).toString()) };
    if (! hasCrashed (who.name, who.format))
    {
        juce::Array<juce::var> list;
        for (const auto& entry : crashedPlugins())
            list.add (identityToVar (entry.name, entry.format));
        list.add (identityToVar (who.name, who.format));
        const auto json = juce::JSON::toString (juce::var (list));
        writeAtomically (directory.getChildFile ("crashed.list"), json.toRawUTF8(), json.getNumBytesAsUTF8());
    }
    return who;
}

std::vector<PluginThumbnailStore::Identity> PluginThumbnailStore::crashedPlugins() const
{
    std::vector<Identity> result;
    const auto parsed = juce::JSON::parse (directory.getChildFile ("crashed.list").loadFileAsString());
    if (const auto* entries = parsed.getArray())
        for (const auto& entry : *entries)
            if (const auto name = entry.getProperty ("name", {}).toString(); name.isNotEmpty())
                result.push_back ({ name, normaliseFormat (entry.getProperty ("format", {}).toString()) });
    return result;
}

bool PluginThumbnailStore::hasCrashed (const juce::String& name, const juce::String& format) const
{
    const auto f = normaliseFormat (format);
    for (const auto& entry : crashedPlugins())
        if (entry.name == name && entry.format == f)
            return true;
    return false;
}

void PluginThumbnailStore::forgetCrashed (const juce::String& name, const juce::String& format)
{
    if (! hasCrashed (name, format))
        return;

    const auto f = normaliseFormat (format);
    juce::Array<juce::var> list;
    for (const auto& entry : crashedPlugins())
        if (! (entry.name == name && entry.format == f))
            list.add (identityToVar (entry.name, entry.format));

    const auto json = juce::JSON::toString (juce::var (list));
    writeAtomically (directory.getChildFile ("crashed.list"), json.toRawUTF8(), json.getNumBytesAsUTF8());
}
