#include <JuceHeader.h>

#include "BackgroundImageStore.h"
#include "SpectrumTap.h"

#include <cmath>
#include <iostream>

/*
    The rack background (issue #92): what the user's own images are called on
    disk and which names the web view may serve, how they are scaled and
    cropped, the store/list/remove round trip — and the spectrum tap the live
    backgrounds react to, fed synthetic tones.
*/

namespace
{
    int failures = 0;

    void check (bool condition, const char* what)
    {
        if (! condition)
        {
            ++failures;
            std::cerr << "FAIL " << what << "\n";
        }
    }

    void testServedNames()
    {
        using S = BackgroundImageStore;
        check (S::isValidId ("0123456789abcdef"), "16 hex digits are an id");
        check (! S::isValidId ("0123456789ABCDEF"), "upper case is not an id the store mints");
        check (! S::isValidId ("0123456789abcde"), "a short id is refused");
        check (S::isServedName ("0123456789abcdef.jpg"), "a picture is served");
        check (S::isServedName ("0123456789abcdef.preview.jpg"), "a preview is served");
        check (! S::isServedName ("0123456789abcdef.png"), "another extension is not served");
        check (! S::isServedName ("../settings.json"), "nothing outside the folder is served");
        check (! S::isServedName ("../0123456789abcdef.jpg"), "a traversal is not served");
        check (! S::isServedName ("x.preview.jpg"), "a preview of no id is not served");
    }

    void testGeometry()
    {
        using S = BackgroundImageStore;
        check (S::fitLongEdge (5120, 2880, 2560) == juce::Rectangle<int> (2560, 1440), "a large landscape scales to the cap");
        check (S::fitLongEdge (1000, 4000, 2560) == juce::Rectangle<int> (640, 2560), "a portrait scales by its height");
        check (S::fitLongEdge (800, 600, 2560) == juce::Rectangle<int> (800, 600), "a small picture is never enlarged");

        const auto wide = S::previewCrop (3000, 1000);
        check (wide.getHeight() == 1000 && wide.getWidth() == 1778 && wide.getX() == 611, "a wide picture is cropped at the sides");
        const auto tall = S::previewCrop (900, 1600);
        check (tall.getWidth() == 900 && tall.getHeight() == 506 && tall.getY() == 547, "a tall picture is cropped top and bottom");
    }

    /** A JPEG's first bytes with an EXIF APP1 carrying one Orientation entry. */
    juce::MemoryBlock exifJpeg (int orientation, bool littleEndian)
    {
        juce::MemoryOutputStream out;
        const auto u16 = [&] (int v, bool little)
        {
            out.writeByte ((char) (little ? v & 0xff : (v >> 8) & 0xff));
            out.writeByte ((char) (little ? (v >> 8) & 0xff : v & 0xff));
        };
        const auto u32 = [&] (int v, bool little)
        {
            for (int i = 0; i < 4; ++i)
                out.writeByte ((char) ((v >> (8 * (little ? i : 3 - i))) & 0xff));
        };
        u16 (0xffd8, false);
        u16 (0xffe1, false);
        u16 (2 + 6 + 8 + 2 + 12 + 4, false);
        out.write ("Exif\0\0", 6);
        out.write (littleEndian ? "II" : "MM", 2);
        u16 (42, littleEndian);
        u32 (8, littleEndian);
        u16 (1, littleEndian);
        u16 (0x0112, littleEndian);
        u16 (3, littleEndian);
        u32 (1, littleEndian);
        u16 (orientation, littleEndian);
        u16 (0, littleEndian);
        u32 (0, littleEndian);
        u16 (0xffda, false);
        return out.getMemoryBlock();
    }

    void testOrientation()
    {
        using S = BackgroundImageStore;
        for (const bool little : { true, false })
        {
            const auto jpeg = exifJpeg (6, little);
            check (S::exifOrientation (jpeg.getData(), jpeg.getSize()) == 6, "the EXIF orientation is read in either byte order");
        }
        const char plain[] = { (char) 0xff, (char) 0xd8, (char) 0xff, (char) 0xda, 0, 2 };
        check (S::exifOrientation (plain, sizeof (plain)) == 1, "a JPEG without EXIF is upright");
        check (S::exifOrientation ("not a jpeg", 10) == 1, "something else is upright");

        // A 4×2 picture, red at its top-left corner.
        juce::Image picture (juce::Image::RGB, 4, 2, true);
        picture.setPixelAt (0, 0, juce::Colours::red);
        const auto red = [] (const juce::Image& image, int x, int y) { return image.getPixelAt (x, y).getRed() > 200; };

        const auto turned = S::applyOrientation (picture, 6);
        check (turned.getWidth() == 2 && turned.getHeight() == 4, "a quarter turn swaps width and height");
        check (red (turned, 1, 0), "a quarter turn clockwise moves the top-left to the top-right");
        const auto back = S::applyOrientation (picture, 8);
        check (red (back, 0, 3), "a quarter turn anticlockwise moves the top-left to the bottom-left");
        check (red (S::applyOrientation (picture, 3), 3, 1), "a half turn moves the top-left to the bottom-right");
        check (S::applyOrientation (picture, 1).getBounds() == picture.getBounds(), "upright is left alone");
    }

    void testRoundTrip()
    {
        const auto dir = juce::File::getSpecialLocation (juce::File::tempDirectory)
                             .getChildFile ("plectrify-background-tests-" + juce::String (juce::Random::getSystemRandom().nextInt()));
        {
            BackgroundImageStore store (dir);
            juce::Image picture (juce::Image::RGB, 3200, 1800, true);
            {
                juce::Graphics g (picture);
                g.setGradientFill (juce::ColourGradient (juce::Colours::navy, 0, 0, juce::Colours::orange, 3200, 1800, false));
                g.fillAll();
            }
            const auto stored = store.store (picture);
            check (stored.has_value(), "a picture is stored");
            if (stored)
            {
                const auto back = juce::ImageFileFormat::loadFrom (stored->image);
                check (back.getWidth() == 2560 && back.getHeight() == 1440, "the stored picture is scaled to the cap");
                const auto preview = juce::ImageFileFormat::loadFrom (stored->preview);
                check (preview.getWidth() == 480 && preview.getHeight() == 270, "the preview is the picker's size");
                check (BackgroundImageStore::isServedName (stored->image.getFileName()), "the stored name is servable");

                const auto listed = store.list();
                check (listed.size() == 1 && listed[0].id == stored->id, "the picture is listed once, by its id");

                // A preview lost on disk is made again by the listing.
                stored->preview.deleteFile();
                const auto relisted = store.list();
                check (relisted.size() == 1 && relisted[0].preview.existsAsFile(), "a missing preview is remade");

                check (store.remove (stored->id), "the picture is removed");
                check (store.list().empty(), "nothing is listed after removal");
                check (! store.remove (stored->id), "removing twice reports nothing removed");
            }
            check (! store.store (juce::Image()).has_value(), "an empty image is not stored");
        }
        dir.deleteRecursively();
    }

    void feed (SpectrumTap& tap, double frequency, float amplitude, double rate)
    {
        juce::AudioBuffer<float> buffer (2, 512);
        for (int block = 0; block < 8; ++block)
        {
            for (int i = 0; i < 512; ++i)
            {
                const auto t = (double) (block * 512 + i) / rate;
                const auto s = amplitude * (float) std::sin (2.0 * juce::MathConstants<double>::pi * frequency * t);
                buffer.setSample (0, i, s);
                buffer.setSample (1, i, s);
            }
            tap.push (buffer, 512);
        }
    }

    int loudestBand (const SpectrumTap::Bands& bands)
    {
        return (int) (std::max_element (bands.levels.begin(), bands.levels.end()) - bands.levels.begin());
    }

    void testSpectrum()
    {
        const double rate = 48000.0;
        {
            SpectrumTap tap;
            tap.prepare (rate);
            feed (tap, 440.0, 0.5f, rate);
            const auto bands = tap.analyse();
            check (bands.level == 0.0f && bands.levels[(size_t) loudestBand (bands)] == 0.0f,
                   "a disarmed tap records nothing");
        }

        SpectrumTap tap;
        tap.prepare (rate);
        tap.setArmed (true);
        for (const double frequency : { 82.4, 440.0, 2500.0, 8000.0 })
        {
            feed (tap, frequency, 0.5f, rate);
            const auto bands = tap.analyse();
            const auto band = loudestBand (bands);
            const auto [lo, hi] = SpectrumTap::bandEdgesHz (band);
            // One band either side: a bin can straddle an edge.
            const auto [lo2, hi2] = SpectrumTap::bandEdgesHz (juce::jmax (0, band - 1));
            const auto [lo3, hi3] = SpectrumTap::bandEdgesHz (juce::jmin (SpectrumTap::numBands - 1, band + 1));
            juce::ignoreUnused (hi2, lo3);
            check (frequency >= lo2 * 0.9 && frequency <= hi3 * 1.1, "a tone lands in its own band");
            check (bands.levels[(size_t) band] > 0.8f, "a -6 dBFS tone reads near the top of the scale");
            check (bands.level > 0.7f, "a -6 dBFS tone reads as loud");
            juce::ignoreUnused (lo, hi);
        }

        check (tap.analyse().level == 0.0f, "nothing pushed since the last frame reads as silence, not the last sound");

        feed (tap, 440.0, 0.0f, rate);
        const auto silent = tap.analyse();
        check (silent.level == 0.0f && silent.levels[(size_t) loudestBand (silent)] == 0.0f, "silence reads as nothing");

        check (SpectrumTap::bandEdgesHz (0).first == SpectrumTap::lowestHz, "the bands start at the lowest frequency");
        check (std::abs (SpectrumTap::bandEdgesHz (SpectrumTap::numBands - 1).second - SpectrumTap::highestHz) < 1.0f,
               "the bands end at the highest frequency");
    }
}

int main()
{
    testServedNames();
    testGeometry();
    testOrientation();
    testRoundTrip();
    testSpectrum();

    if (failures == 0)
        std::cout << "All background tests passed\n";
    return failures == 0 ? 0 : 1;
}
