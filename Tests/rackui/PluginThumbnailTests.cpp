#include <JuceHeader.h>

#include "PluginThumbnailStore.h"

#include <iostream>

/*
    The drawer's plugin thumbnails: what a stored picture is called on disk,
    which captures are thrown away as blank, how a picture is scaled, and the
    store/list/remove round trip. The screen read-back needs a window on
    screen and is not exercised here.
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

    juce::Image solid (juce::Colour colour, int w = 400, int h = 300)
    {
        juce::Image image (juce::Image::ARGB, w, h, false);
        juce::Graphics g (image);
        g.fillAll (colour);
        return image;
    }

    /** Something with the parts a plugin face has: a panel, knobs, a label. */
    juce::Image pluginFace()
    {
        auto image = solid (juce::Colour (0xff2a2a30));
        juce::Graphics g (image);
        for (int i = 0; i < 5; ++i)
        {
            g.setColour (juce::Colour (0xffd0a040));
            g.fillEllipse ((float) (30 + i * 70), 120.0f, 50.0f, 50.0f);
            g.setColour (juce::Colours::black);
            g.drawLine ((float) (55 + i * 70), 145.0f, (float) (55 + i * 70), 122.0f, 3.0f);
        }
        g.setColour (juce::Colours::white);
        g.fillRect (20, 20, 360, 40);
        return image;
    }

    void testFileStem()
    {
        using S = PluginThumbnailStore;
        check (S::fileStemFor ("Neural Amp Modeler", "vst3") == S::fileStemFor ("Neural Amp Modeler", "vst3"),
               "a stem is stable");
        check (S::fileStemFor ("Neural Amp Modeler", "vst3") != S::fileStemFor ("Neural Amp Modeler", "legacy"),
               "the format is part of the stem");
        check (S::fileStemFor ("A", "vst3") != S::fileStemFor ("B", "vst3"), "the name is part of the stem");
        check (S::fileStemFor ("X", "") == S::fileStemFor ("X", "vst3"), "a missing format reads as VST3");
        check (S::fileStemFor ("X", "VST") == S::fileStemFor ("X", "vst3"), "only 'legacy' is the older format");

        const auto stem = S::fileStemFor ("Some/Plugin: \"Name\" <x>?", "legacy");
        check (stem.startsWith ("legacy-"), "the stem starts with the format");
        check (stem.length() == 7 + 16, "the stem has a fixed length");
        check (stem.containsOnly ("legacy-0123456789abcdef"), "the stem is safe on every file system");
    }

    void testFit()
    {
        using S = PluginThumbnailStore;
        check (S::fitWithin (960, 640, 480, 320) == juce::Rectangle<int> (480, 320), "scales down to the bounds");
        check (S::fitWithin (1000, 300, 480, 320) == juce::Rectangle<int> (480, 144), "keeps a wide aspect");
        check (S::fitWithin (300, 1000, 480, 320) == juce::Rectangle<int> (96, 320), "keeps a tall aspect");
        check (S::fitWithin (200, 100, 480, 320) == juce::Rectangle<int> (200, 100), "never enlarges");
        check (S::fitWithin (0, 0, 480, 320) == juce::Rectangle<int> (1, 1), "a degenerate size stays valid");
    }

    void testBlank()
    {
        using S = PluginThumbnailStore;
        check (S::looksBlank (solid (juce::Colours::black)), "solid black is blank");
        check (S::looksBlank (solid (juce::Colours::white)), "solid white is blank");
        check (S::looksBlank ({}), "no image is blank");
        check (S::looksBlank (solid (juce::Colours::red, 4, 4)), "a few pixels are blank");

        // A gentle gradient is still one flat panel to the eye.
        juce::Image gradient (juce::Image::ARGB, 400, 300, false);
        {
            juce::Graphics g (gradient);
            g.setGradientFill (juce::ColourGradient (juce::Colour (0xff303030), 0, 0,
                                                     juce::Colour (0xff383838), 400, 300, false));
            g.fillAll();
        }
        check (S::looksBlank (gradient), "a near-flat gradient is blank");

        // One tiny speck on black is what a half-painted GPU editor looks like.
        auto speck = solid (juce::Colours::black);
        {
            juce::Graphics g (speck);
            g.setColour (juce::Colours::white);
            g.fillRect (10, 10, 6, 6);
        }
        check (S::looksBlank (speck), "a speck on black is blank");

        check (! S::looksBlank (pluginFace()), "a plugin face is not blank");
    }

    void testRoundTrip()
    {
        const auto dir = juce::File::getSpecialLocation (juce::File::tempDirectory)
                             .getChildFile ("plectrify-thumbnail-test-" + juce::Uuid().toDashedString());
        {
            PluginThumbnailStore store (dir);
            check (store.list().empty(), "a missing folder lists nothing");
            check (! store.has ("Amp", "vst3"), "nothing is stored yet");

            juce::Image big (juce::Image::ARGB, 1200, 800, true);   // transparent: flattened
            {
                juce::Graphics g (big);
                g.drawImage (pluginFace(), big.getBounds().toFloat());
            }
            const auto stored = store.store ("Amp", "vst3", big);
            check (stored.has_value() && stored->image.existsAsFile()
                       && stored->width == PluginThumbnailStore::maxWidth && stored->height == PluginThumbnailStore::maxHeight,
                   "storing returns the file and its size");
            check (stored.has_value() && stored->copies.size() == PluginThumbnailStore::copyHeights.size(),
                   "a 400-high picture gets every copy");
            const auto stem = PluginThumbnailStore::fileStemFor ("Amp", "vst3");
            for (const int h : PluginThumbnailStore::copyHeights)
            {
                const auto copy = juce::ImageFileFormat::loadFrom (dir.getChildFile (stem + ".h" + juce::String (h) + ".jpg"));
                check (copy.getHeight() == h && copy.getWidth() == h * 3 / 2,
                       "each copy keeps the picture's shape");
            }
            check (store.has ("Amp", "vst3"), "the picture is stored");
            check (! store.has ("Amp", "legacy"), "the other format has no picture");

            const auto entries = store.list();
            check (entries.size() == 1, "one entry is listed");
            if (entries.size() == 1)
            {
                check (entries[0].name == "Amp" && entries[0].format == "vst3", "the entry names its plugin");
                check (entries[0].width == PluginThumbnailStore::maxWidth && entries[0].height == PluginThumbnailStore::maxHeight,
                       "the sidecar keeps the picture's size");
                auto loaded = juce::ImageFileFormat::loadFrom (entries[0].image);
                check (loaded.getWidth() == PluginThumbnailStore::maxWidth
                           && loaded.getHeight() == PluginThumbnailStore::maxHeight,
                       "the stored picture is scaled to fit");
                const auto loadedBack = store.load (entries[0]);
                check (loadedBack && loadedBack->image == stored->image && loadedBack->copies == stored->copies
                           && loadedBack->width == stored->width && loadedBack->height == stored->height,
                       "loading reads back what was stored");

                // A picture from before sizes and copies: an old sidecar, no copies.
                for (const int h : PluginThumbnailStore::copyHeights)
                    dir.getChildFile (stem + ".h" + juce::String (h) + ".jpg").deleteFile();
                dir.getChildFile (stem + ".json").replaceWithText ("{\"name\":\"Amp\",\"format\":\"vst3\"}");
                const auto old = store.list();
                check (old.size() == 1 && old[0].width == 0, "an old sidecar has no size");
                const auto migrated = old.size() == 1 ? store.load (old[0]) : std::nullopt;
                check (migrated && migrated->copies.size() == PluginThumbnailStore::copyHeights.size()
                           && migrated->width == PluginThumbnailStore::maxWidth
                           && dir.getChildFile (stem + ".h48.jpg").existsAsFile(),
                       "an old picture gets its size and copies on load");
                check (store.list()[0].height == PluginThumbnailStore::maxHeight, "and its sidecar keeps the size");
            }

            // Replacing keeps one entry.
            juce::Image shortOne (juce::Image::RGB, 300, 100, true);
            {
                juce::Graphics g (shortOne);
                g.drawImage (pluginFace(), shortOne.getBounds().toFloat());
            }
            const auto replaced = store.store ("Amp", "vst3", shortOne);
            check (replaced.has_value(), "a picture can be replaced");
            check (store.list().size() == 1, "replacing keeps one entry");
            check (replaced && replaced->copies.size() == 2, "a 100-high picture gets only the shorter copies");
            check (! dir.getChildFile (stem + ".h160.jpg").existsAsFile(),
                   "a shorter replacement drops the taller picture's copies");

            // A stray sidecar naming another plugin than its stem is ignored.
            dir.getChildFile ("vst3-0000000000000000.json").replaceWithText ("{\"name\":\"Other\"}");
            dir.getChildFile ("vst3-0000000000000000.jpg").replaceWithText ("x");
            check (store.list().size() == 1, "a sidecar under the wrong stem is not listed");

            // The batch's crash guard: a marker left behind joins the crash list.
            check (! store.adoptLeftoverMarker().has_value(), "no marker, nothing adopted");
            store.markCapturing ("Crashy", "legacy");
            check (store.list().size() == 1, "the marker is not listed as a picture");
            const auto adopted = store.adoptLeftoverMarker();
            check (adopted && adopted->name == "Crashy" && adopted->format == "legacy", "a leftover marker names its plugin");
            check (store.hasCrashed ("Crashy", "legacy"), "an adopted plugin is on the crash list");
            check (! store.hasCrashed ("Crashy", "vst3"), "the crash list keeps formats apart");
            check (! store.adoptLeftoverMarker().has_value(), "a marker is adopted once");
            store.markCapturing ("Fine", "vst3");
            store.clearCapturing();
            check (! store.adoptLeftoverMarker().has_value(), "a cleared marker blames nobody");
            store.forgetCrashed ("Crashy", "legacy");
            check (store.crashedPlugins().empty(), "a plugin can be taken off the crash list");

            check (store.remove ("Amp", "vst3"), "removing reports it was there");
            check (! store.has ("Amp", "vst3"), "the picture is gone");
            check (! dir.getChildFile (stem + ".h48.jpg").existsAsFile(), "its copies are gone too");
            check (! store.remove ("Amp", "vst3"), "removing twice reports nothing");
        }
        dir.deleteRecursively();
    }

    void testServedNames()
    {
        using S = PluginThumbnailStore;
        const auto stem = S::fileStemFor ("Amp", "vst3");
        check (S::isServedName (stem + ".jpg"), "a picture is served");
        check (S::isServedName (stem + ".h96.jpg"), "a copy is served");
        check (S::isServedName (S::fileStemFor ("Amp", "legacy") + ".h48.jpg"), "a legacy plugin's copy is served");
        check (! S::isServedName (stem + ".json"), "a sidecar is not served");
        check (! S::isServedName (stem + ".h97.jpg"), "a height the store never writes is not served");
        check (! S::isServedName ("../settings.json"), "nothing outside the folder is served");
        check (! S::isServedName ("vst3-zzzzzzzzzzzzzzzz.jpg"), "a stem that is not a hash is not served");
        check (! S::isServedName ("crashed.list"), "the crash list is not served");
    }
}

int main()
{
    testFileStem();
    testServedNames();
    testFit();
    testBlank();
    testRoundTrip();

    if (failures == 0)
        std::cout << "All plugin thumbnail tests passed\n";
    return failures == 0 ? 0 : 1;
}
