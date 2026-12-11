#pragma once

#include <JuceHeader.h>

/**
    A resizable window that hosts a hosted plugin's own editor (or a generic
    parameter panel if the plugin provides no custom UI or its editor fails to
    create). Closing the window notifies its owner exactly once; the owner must
    defer destruction until after closeButtonPressed() has returned.
*/
class PluginEditorWindow : public juce::DocumentWindow
{
public:
    PluginEditorWindow (juce::AudioPluginInstance& plugin, std::function<void()> onCloseCallback);
    ~PluginEditorWindow() override;

    void closeButtonPressed() override;

    /** False when the window fell back to JUCE's generic parameter panel: a
        column of sliders looks the same for every plugin, so it is never
        worth a drawer thumbnail. */
    bool hostsPluginsOwnEditor() const noexcept { return ownEditor; }

    /** What the plugin's editor is showing right now, read back from the
        screen (NativeWindowCapture) and cut to the editor's own area. Invalid
        when the window is not on screen or the read failed. */
    juce::Image captureEditor();

private:
    std::function<void()> onClose;
    bool ownEditor = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (PluginEditorWindow)
};
