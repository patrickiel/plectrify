#include "PluginEditorWindow.h"

#include "NativeWindowCapture.h"

PluginEditorWindow::PluginEditorWindow (juce::AudioPluginInstance& plugin,
                                        std::function<void()> onCloseCallback)
    : juce::DocumentWindow (plugin.getName(),
                            juce::Colours::darkgrey,
                            juce::DocumentWindow::closeButton),
      onClose (std::move (onCloseCallback))
{
    // Prefer the plugin's own editor; fall back to a generic parameter view.
    // JUCE allows createEditor() to return null even when hasEditor() said
    // true (GPU/resource failure, or a lying plugin), so the fallback also
    // covers that case rather than crashing the host.
    juce::AudioProcessorEditor* editor = plugin.hasEditor()
                                             ? plugin.createEditorAndMakeActive()
                                             : nullptr;
    ownEditor = editor != nullptr;
    if (editor == nullptr)
        editor = new juce::GenericAudioProcessorEditor (plugin);

    setUsingNativeTitleBar (true);
    setContentOwned (editor, /*resizeToFit*/ true);
    setResizable (editor->isResizable(), false);
    centreWithSize (getWidth(), getHeight());
    setVisible (true);
}

PluginEditorWindow::~PluginEditorWindow()
{
    clearContentComponent();
}

void PluginEditorWindow::closeButtonPressed()
{
    // The callback ultimately owns this window. Move it out before invoking so
    // repeated close messages cannot schedule duplicate destruction.
    auto callback = std::move (onClose);
    onClose = nullptr;
    if (callback != nullptr)
        callback();
}

juce::Image PluginEditorWindow::captureEditor()
{
    auto* editor = getContentComponent();
    auto* peer = getPeer();

    if (editor == nullptr || peer == nullptr || ! isShowing() || isMinimised())
        return {};

    const auto pixels = plectrify::NativeWindowCapture::captureClientArea (peer->getNativeHandle());
    auto& peerComponent = peer->getComponent();
    if (pixels.empty() || peerComponent.getWidth() <= 0)
        return {};

    // The capture is in physical pixels and the component tree in logical
    // ones; their ratio is the scale, whatever the OS and the display say it
    // is — the one number no platform can get wrong.
    const double scale = (double) pixels.width / (double) peerComponent.getWidth();
    const auto area = peerComponent.getLocalArea (editor, editor->getLocalBounds()).toDouble() * scale;
    const auto crop = area.toNearestIntEdges().getIntersection ({ pixels.width, pixels.height });
    if (crop.isEmpty())
        return {};

    juce::Image image (juce::Image::ARGB, crop.getWidth(), crop.getHeight(), false);
    juce::Image::BitmapData out (image, juce::Image::BitmapData::writeOnly);
    for (int y = 0; y < crop.getHeight(); ++y)
    {
        const auto* row = pixels.argb.data() + (size_t) (crop.getY() + y) * (size_t) pixels.width
                          + (size_t) crop.getX();
        for (int x = 0; x < crop.getWidth(); ++x)
            out.setPixelColour (x, y, juce::Colour (row[x]));
    }
    return image;
}
