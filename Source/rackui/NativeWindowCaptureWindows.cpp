// Deliberately without JuceHeader.h: its `using namespace juce` collides with
// <windows.h> (Rectangle, among others).
#if defined(_WIN32)

#include "NativeWindowCapture.h"

#ifndef WIN32_LEAN_AND_MEAN
 #define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
 #define NOMINMAX
#endif
#include <windows.h>

// Windows 8.1 and later; absent from older SDK headers.
#ifndef PW_RENDERFULLCONTENT
 #define PW_RENDERFULLCONTENT 0x00000002
#endif

namespace plectrify::NativeWindowCapture
{
Pixels captureClientArea (void* nativeHandle)
{
    Pixels result;
    const auto hwnd = static_cast<HWND> (nativeHandle);

    if (hwnd == nullptr || ! IsWindowVisible (hwnd) || IsIconic (hwnd))
        return result;

    RECT client {};
    if (! GetClientRect (hwnd, &client))
        return result;

    const int width = client.right - client.left;
    const int height = client.bottom - client.top;
    if (width <= 0 || height <= 0)
        return result;

    HDC windowDC = GetDC (hwnd);
    if (windowDC == nullptr)
        return result;

    HDC memoryDC = CreateCompatibleDC (windowDC);

    BITMAPINFO info {};
    info.bmiHeader.biSize = sizeof (info.bmiHeader);
    info.bmiHeader.biWidth = width;
    info.bmiHeader.biHeight = -height;   // top-down rows
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    info.bmiHeader.biCompression = BI_RGB;

    void* bits = nullptr;
    HBITMAP bitmap = memoryDC != nullptr
                         ? CreateDIBSection (memoryDC, &info, DIB_RGB_COLORS, &bits, nullptr, 0)
                         : nullptr;

    if (bitmap != nullptr && bits != nullptr)
    {
        const auto previous = SelectObject (memoryDC, bitmap);

        // PW_RENDERFULLCONTENT asks DWM for the composed window, so a plugin's
        // child HWND — including a Direct2D or OpenGL one — is in the picture,
        // which a plain BitBlt of a covered window would not guarantee.
        if (PrintWindow (hwnd, memoryDC, PW_CLIENTONLY | PW_RENDERFULLCONTENT))
        {
            GdiFlush();
            result.width = width;
            result.height = height;
            result.argb.resize ((size_t) width * (size_t) height);

            // A 32-bit BI_RGB DIB is BGRX in memory, which on a little-endian
            // machine is 0xXXRRGGBB as a 32-bit word; the X byte is undefined.
            const auto* source = static_cast<const std::uint32_t*> (bits);
            for (size_t i = 0; i < result.argb.size(); ++i)
                result.argb[i] = source[i] | 0xff000000u;
        }

        SelectObject (memoryDC, previous);
    }

    if (bitmap != nullptr)
        DeleteObject (bitmap);
    if (memoryDC != nullptr)
        DeleteDC (memoryDC);
    ReleaseDC (hwnd, windowDC);

    return result;
}
} // namespace plectrify::NativeWindowCapture

#endif
