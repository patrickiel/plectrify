#include "EngineWebView.h"
#include "AppPaths.h"
#include "BackgroundImageStore.h"
#include "PluginThumbnailStore.h"

#include <cstring>

namespace plectrify
{

juce::Colour appBackgroundColour()
{
    return juce::Colour::fromRGB (2, 3, 5);
}

void AmpWebBrowserComponent::paint (juce::Graphics& graphics)
{
    juce::WebBrowserComponent::paint (graphics);
    graphics.fillAll (appBackgroundColour());

    if (loadError.isEmpty())
        return;

    juce::String message = "Plectrify could not show its window.\n\n" + loadError;

    // The standalone logs to a file; the plugin build has no logger of its own.
    if (auto* fileLogger = dynamic_cast<juce::FileLogger*> (juce::Logger::getCurrentLogger()))
        message << "\n\nDetails are in " << fileLogger->getLogFile().getFullPathName();

    graphics.setColour (juce::Colours::white.withAlpha (0.85f));
    graphics.setFont (juce::FontOptions (15.0f));
    graphics.drawFittedText (message, getLocalBounds().reduced (32), juce::Justification::centred, 12);
}

bool AmpWebBrowserComponent::pageLoadHadNetworkError (const juce::String& errorInfo)
{
    juce::Logger::writeToLog ("Web view: page load failed: " + errorInfo);

   #if JUCE_LINUX
    // The backend adds its XEmbed view as a child once its process is up, so
    // no child means nothing will ever cover this surface.
    if (getNumChildComponents() == 0)
    {
        loadError = errorInfo.isNotEmpty() ? errorInfo : juce::String ("Unknown error.");
        repaint();
    }
   #endif

    // Keep JUCE's own error page wherever there is a view to show it in.
    return true;
}

void AmpWebBrowserComponent::pageFinishedLoading (const juce::String&)
{
    // A later load succeeded: nothing stale may show through during a resize.
    if (loadError.isNotEmpty())
    {
        loadError = {};
        repaint();
    }
}

namespace
{
    juce::String mimeForExtension (const juce::String& ext)
    {
        if (ext == ".html") return "text/html";
        if (ext == ".js" || ext == ".mjs") return "text/javascript";
        if (ext == ".css")  return "text/css";
        if (ext == ".json") return "application/json";
        if (ext == ".svg")  return "image/svg+xml";
        if (ext == ".png")  return "image/png";
        if (ext == ".webp") return "image/webp";
        if (ext == ".jpg" || ext == ".jpeg") return "image/jpeg";
        if (ext == ".ico")  return "image/x-icon";
        if (ext == ".woff2") return "font/woff2";
        return "application/octet-stream";
    }
}

std::optional<juce::WebBrowserComponent::Resource> provideUiResource (const juce::String& path)
{
    auto dist = moduleResourceDir().getChildFile ("ui");

   #ifdef PLECTRIFY_UI_DIST_DIR
    if (! dist.isDirectory())
        dist = juce::File (PLECTRIFY_UI_DIST_DIR);
   #endif

    const juce::String rel = (path == "/") ? "index.html"
                                           : path.upToFirstOccurrenceOf ("?", false, false)
                                                 .upToFirstOccurrenceOf ("#", false, false)
                                                 .trimCharactersAtStart ("/");

    // The drawer's plugin pictures, served as files rather than sent as data:
    // the page holds a short address per picture and the browser loads only
    // what it draws. Only names the store itself writes are answered, so the
    // route reaches nothing else in the data root.
    if (rel.startsWith (PluginThumbnailStore::servedPrefix))
    {
        const auto name = rel.fromFirstOccurrenceOf (PluginThumbnailStore::servedPrefix, false, false);
        if (! PluginThumbnailStore::isServedName (name))
            return std::nullopt;

        juce::MemoryBlock picture;
        if (! appDataDir().getChildFile ("plugin-thumbnails").getChildFile (name).loadFileAsData (picture))
            return std::nullopt;

        std::vector<std::byte> bytes (picture.getSize());
        std::memcpy (bytes.data(), picture.getData(), picture.getSize());
        return juce::WebBrowserComponent::Resource { std::move (bytes), "image/jpeg" };
    }

    // The user's own rack backgrounds (issue #92), served the same way and
    // under the same rule: only the names the store writes. The built-in
    // pictures share the prefix (ui/public/backgrounds/), so any other name
    // falls through to the bundled UI below.
    if (const auto name = rel.fromFirstOccurrenceOf (BackgroundImageStore::servedPrefix, false, false);
        rel.startsWith (BackgroundImageStore::servedPrefix) && BackgroundImageStore::isServedName (name))
    {
        juce::MemoryBlock picture;
        if (! appDataDir().getChildFile ("backgrounds").getChildFile (name).loadFileAsData (picture))
            return std::nullopt;

        std::vector<std::byte> bytes (picture.getSize());
        std::memcpy (bytes.data(), picture.getData(), picture.getSize());
        return juce::WebBrowserComponent::Resource { std::move (bytes), "image/jpeg" };
    }

    const juce::File file = dist.getChildFile (rel);

    juce::MemoryBlock mb;
    if (! file.existsAsFile() || ! file.loadFileAsData (mb))
    {
        // Diagnostic page so a miss is visible instead of a blank "can't reach".
        const juce::String html =
            "<html><body style='font-family:sans-serif;background:#111;color:#eee;padding:24px'>"
            "<h2>Plectrify resource not found</h2>"
            "<p>requested path: <code>" + path + "</code></p>"
            "<p>resolved file: <code>" + file.getFullPathName() + "</code></p>"
            "<p>dist dir exists: <code>" + juce::String (dist.isDirectory() ? "yes" : "no") + "</code></p>"
            "<p>index.html exists: <code>"
            + juce::String (dist.getChildFile ("index.html").existsAsFile() ? "yes" : "no") + "</code></p>"
            "</body></html>";
        std::vector<std::byte> bytes (html.getNumBytesAsUTF8());
        std::memcpy (bytes.data(), html.toRawUTF8(), bytes.size());
        return juce::WebBrowserComponent::Resource { std::move (bytes), "text/html" };
    }

    std::vector<std::byte> data (mb.getSize());
    std::memcpy (data.data(), mb.getData(), mb.getSize());

    return juce::WebBrowserComponent::Resource { std::move (data),
                                                 mimeForExtension (file.getFileExtension().toLowerCase()) };
}

juce::String uiNavigationTarget()
{
   #if JUCE_DEBUG
    const auto devUrl = juce::SystemStats::getEnvironmentVariable ("PLECTRIFY_DEV_URL", {}).trim();
    if (devUrl.isNotEmpty())
        return devUrl;
   #endif
    return juce::WebBrowserComponent::getResourceProviderRoot();
}

juce::WebBrowserComponent::Options makeEngineWebViewOptions (const juce::File& userDataFolder)
{
   #if JUCE_WINDOWS
    // Installed builds live under Program Files, which is not a writable
    // WebView2 user-data location for a normal user (and a DAW hosting the
    // plugin build sits somewhere just as read-only). The browser profile
    // lives beside the rest of Plectrify's user data instead.
    userDataFolder.createDirectory();
   #else
    juce::ignoreUnused (userDataFolder);
   #endif

    return juce::WebBrowserComponent::Options{}
       #if JUCE_WINDOWS
        .withBackend (juce::WebBrowserComponent::Options::Backend::webview2)
        // WebView2 otherwise exposes its default white backing surface while
        // the web compositor catches up with rapid scrolling or window resizes.
        .withWinWebView2Options (juce::WebBrowserComponent::Options::WinWebView2{}
                                    .withUserDataFolder (userDataFolder)
                                    .withBackgroundColour (appBackgroundColour()))
       #endif
        // macOS takes JUCE's default backend (WKWebView); the white-flash
        // mitigation there is AmpWebBrowserComponent::paint.
        .withNativeIntegrationEnabled()
        .withResourceProvider ([] (const juce::String& path) { return provideUiResource (path); });
}

} // namespace plectrify
