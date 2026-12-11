// Deliberately without JuceHeader.h: it brings `using namespace juce`, whose
// Time, Font and Drawable collide with Xlib's typedefs of the same names.
#if defined(__linux__)

#include "NativeWindowCapture.h"

#include <X11/Xlib.h>
#include <X11/Xutil.h>

namespace plectrify::NativeWindowCapture
{
namespace
{
/** One connection for the life of the process, opened on first use — a window
    id is valid on any connection to the same server. Null when no display can
    be opened (headless), which is remembered rather than retried. */
Display* sharedDisplay()
{
    static Display* const display = XOpenDisplay (nullptr);
    return display;
}

/** Xlib's error handler is process-wide, and the default one exits. JUCE
    installs a logging one, but this file does not lean on that: an XGetImage
    on a window that went away between the check and the read is an error to
    note, not a reason to take the app down. */
bool captureFailed = false;

int recordError (Display*, XErrorEvent*)
{
    captureFailed = true;
    return 0;
}

/** Bit position and width of a visual's channel mask, for the generic path. */
void maskShape (unsigned long mask, int& shift, int& bits)
{
    shift = 0;
    bits = 0;
    if (mask == 0)
        return;
    while ((mask & 1ul) == 0)
    {
        mask >>= 1;
        ++shift;
    }
    while ((mask & 1ul) != 0)
    {
        mask >>= 1;
        ++bits;
    }
}

std::uint32_t channel (unsigned long pixel, int shift, int bits)
{
    if (bits <= 0)
        return 0;
    const auto value = (std::uint32_t) ((pixel >> shift) & ((1ul << bits) - 1));
    return bits >= 8 ? value >> (bits - 8) : (value * 255u) / ((1u << bits) - 1);
}
} // namespace

Pixels captureClientArea (void* nativeHandle)
{
    Pixels result;
    auto* display = sharedDisplay();
    const auto window = (Window) reinterpret_cast<std::uintptr_t> (nativeHandle);

    if (display == nullptr || window == 0)
        return result;

    captureFailed = false;
    const auto previousHandler = XSetErrorHandler (recordError);

    XWindowAttributes attributes {};
    XImage* image = nullptr;

    // Only a viewable window has contents to read. Under a compositor — every
    // Wayland session's Xwayland, and most X11 desktops — the window is
    // redirected to a pixmap of its own, which already holds the plugin's
    // child window and stays readable while something covers it.
    if (XGetWindowAttributes (display, window, &attributes) != 0
        && attributes.map_state == IsViewable && attributes.width > 0 && attributes.height > 0)
    {
        XSync (display, False);
        image = XGetImage (display, window, 0, 0, (unsigned) attributes.width,
                           (unsigned) attributes.height, AllPlanes, ZPixmap);
    }

    XSync (display, False);
    XSetErrorHandler (previousHandler);

    if (image == nullptr)
        return result;

    if (! captureFailed)
    {
        result.width = image->width;
        result.height = image->height;
        result.argb.resize ((size_t) image->width * (size_t) image->height);

        const bool plainTrueColour = image->bits_per_pixel == 32 && image->red_mask == 0xff0000
                                     && image->green_mask == 0x00ff00 && image->blue_mask == 0x0000ff
                                     && image->byte_order == LSBFirst;

        if (plainTrueColour)
        {
            // The common case, a 24/32-bit TrueColor visual: rows are already
            // 0xXXRRGGBB words, so only the padding byte needs replacing.
            for (int y = 0; y < image->height; ++y)
            {
                const auto* row = reinterpret_cast<const std::uint32_t*> (image->data
                                                                          + (size_t) y * (size_t) image->bytes_per_line);
                auto* out = result.argb.data() + (size_t) y * (size_t) image->width;
                for (int x = 0; x < image->width; ++x)
                    out[x] = row[x] | 0xff000000u;
            }
        }
        else
        {
            int rs, rb, gs, gb, bs, bb;
            maskShape (image->red_mask, rs, rb);
            maskShape (image->green_mask, gs, gb);
            maskShape (image->blue_mask, bs, bb);

            for (int y = 0; y < image->height; ++y)
                for (int x = 0; x < image->width; ++x)
                {
                    const auto pixel = XGetPixel (image, x, y);
                    result.argb[(size_t) y * (size_t) image->width + (size_t) x]
                        = 0xff000000u | (channel (pixel, rs, rb) << 16) | (channel (pixel, gs, gb) << 8)
                          | channel (pixel, bs, bb);
                }
        }
    }

    XDestroyImage (image);

    if (captureFailed)
        result = {};

    return result;
}
} // namespace plectrify::NativeWindowCapture

#endif
