// Deliberately without JuceHeader.h, like the other two implementations.
#include "NativeWindowCapture.h"

#import <Cocoa/Cocoa.h>
#include <dlfcn.h>

namespace plectrify::NativeWindowCapture
{
namespace
{
/** CGWindowListCreateImage, resolved at run time. It is deprecated since macOS
    14 and recent SDKs refuse to compile a call to it, but the OS still ships
    it — and for a window of the calling process it needs no Screen Recording
    permission, which ScreenCaptureKit cannot promise. The option values are
    spelled as numbers for the same reason: they are declared beside it. */
using CreateWindowImage = CGImageRef (*) (CGRect, uint32_t, uint32_t, uint32_t);

constexpr uint32_t optionIncludingWindow = 1u << 3;   // kCGWindowListOptionIncludingWindow
constexpr uint32_t imageIgnoreFraming    = 1u << 0;   // kCGWindowImageBoundsIgnoreFraming
constexpr uint32_t imageBestResolution   = 1u << 3;   // kCGWindowImageBestResolution

CreateWindowImage windowImageFunction()
{
    static const auto function = reinterpret_cast<CreateWindowImage> (dlsym (RTLD_DEFAULT, "CGWindowListCreateImage"));
    return function;
}

/** Draws a CGImage into a BGRA buffer: premultiplied-first, little-endian is
    0xAARRGGBB as a 32-bit word, which is the shape Pixels promises. */
Pixels toPixels (CGImageRef image)
{
    Pixels result;
    const auto width = (int) CGImageGetWidth (image);
    const auto height = (int) CGImageGetHeight (image);
    if (width <= 0 || height <= 0)
        return result;

    result.width = width;
    result.height = height;
    result.argb.assign ((size_t) width * (size_t) height, 0xff000000u);

    auto colourSpace = CGColorSpaceCreateDeviceRGB();
    auto context = CGBitmapContextCreate (result.argb.data(), (size_t) width, (size_t) height, 8,
                                          (size_t) width * 4, colourSpace,
                                          (CGBitmapInfo) kCGImageAlphaPremultipliedFirst
                                              | (CGBitmapInfo) kCGBitmapByteOrder32Little);
    CGColorSpaceRelease (colourSpace);

    if (context == nullptr)
        return {};

    CGContextDrawImage (context, CGRectMake (0, 0, width, height), image);
    CGContextRelease (context);

    for (auto& pixel : result.argb)
        pixel |= 0xff000000u;

    return result;
}

/** The view's own area, cut out of an image of its whole window (title bar
    included, shadow not). Window coordinates rise from the bottom; the image's
    rows run from the top. */
CGImageRef cropToView (CGImageRef windowImage, NSView* view, NSWindow* window)
{
    const NSRect frame = [window frame];
    if (frame.size.width <= 0 || frame.size.height <= 0)
        return nullptr;

    const NSRect inWindow = [view convertRect:[view bounds] toView:nil];
    const CGFloat scale = (CGFloat) CGImageGetWidth (windowImage) / frame.size.width;

    const CGRect crop = CGRectMake (inWindow.origin.x * scale,
                                    (frame.size.height - inWindow.origin.y - inWindow.size.height) * scale,
                                    inWindow.size.width * scale,
                                    inWindow.size.height * scale);
    return CGImageCreateWithImageInRect (windowImage, CGRectIntegral (crop));
}
} // namespace

Pixels captureClientArea (void* nativeHandle)
{
    @autoreleasepool
    {
        auto* view = (__bridge NSView*) nativeHandle;
        if (view == nil)
            return {};

        NSWindow* window = [view window];
        if (window == nil || ! [window isVisible] || [window isMiniaturized])
            return {};

        if (auto create = windowImageFunction())
        {
            if (auto windowImage = create (CGRectNull, optionIncludingWindow, (uint32_t) [window windowNumber],
                                           imageIgnoreFraming | imageBestResolution))
            {
                auto viewImage = cropToView (windowImage, view, window);
                CGImageRelease (windowImage);

                if (viewImage != nullptr)
                {
                    auto pixels = toPixels (viewImage);
                    CGImageRelease (viewImage);
                    if (! pixels.empty())
                        return pixels;
                }
            }
        }

        // The view hierarchy drawing itself into a bitmap. Misses Metal and
        // OpenGL content, which then reads back blank and is discarded by the
        // caller's blank check rather than stored.
        const NSRect bounds = [view bounds];
        NSBitmapImageRep* rep = [view bitmapImageRepForCachingDisplayInRect:bounds];
        if (rep == nil)
            return {};

        [view cacheDisplayInRect:bounds toBitmapImageRep:rep];
        if (auto cgImage = [rep CGImage])
            return toPixels (cgImage);

        return {};
    }
}
} // namespace plectrify::NativeWindowCapture
