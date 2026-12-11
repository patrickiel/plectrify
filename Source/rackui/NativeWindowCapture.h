#pragma once

#include <cstdint>
#include <vector>

/**
    Reads back what a native window is showing, for the drawer's plugin
    thumbnails (PluginThumbnailStore). JUCE's createComponentSnapshot cannot
    do this for a plugin editor: the plugin draws into a native child window
    of its own, and JUCE's wrapper component paints black over that area.

    One implementation per OS, each in its own file and each without
    JuceHeader.h, whose `using namespace juce` collides with the OS headers
    (the WindowsWindowState / LinuxWindowState rule):

      - Windows: PrintWindow with PW_RENDERFULLCONTENT on the window's client
        area, which DWM composes including child windows.
      - Linux: XGetImage on the X11 window, on a connection of our own.
      - macOS: CGWindowListCreateImage on the window that view sits in,
        looked up at run time (deprecated, and removed from recent SDKs'
        headers, though still in the OS); NSView's own caching otherwise. A
        process may capture its own windows without the Screen Recording
        permission.

    Only ever called on a window Plectrify itself created and is showing.
    Message thread only.
*/
namespace plectrify::NativeWindowCapture
{
struct Pixels
{
    int width = 0;
    int height = 0;
    /** Row-major, top row first, 0xAARRGGBB with alpha always opaque. */
    std::vector<std::uint32_t> argb;

    bool empty() const noexcept { return width <= 0 || height <= 0 || argb.empty(); }
};

/** The client area of the window behind a JUCE peer's native handle (an
    HWND, an X11 Window, an NSView*), in physical pixels — whatever scale that
    is relative to the peer's logical size is the caller's to work out from
    the two widths. Empty when the window is not on screen or the read fails. */
Pixels captureClientArea (void* nativeHandle);
} // namespace plectrify::NativeWindowCapture
