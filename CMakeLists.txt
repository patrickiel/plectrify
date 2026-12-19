cmake_minimum_required(VERSION 3.22)

# macOS target settings — cache defaults set before project() so the first
# configure picks them up. Apple Silicon only; the 13.3 floor is set by the UI
# (relative colour syntax needs the WebKit shipped with Safari 16.4, and
# WKWebView tracks the OS WebKit). Inert on other platforms.
if (APPLE)
    set(CMAKE_OSX_DEPLOYMENT_TARGET "13.3" CACHE STRING "Minimum macOS version")
    set(CMAKE_OSX_ARCHITECTURES "arm64" CACHE STRING "Target architectures")
endif()

file(STRINGS "${CMAKE_CURRENT_LIST_DIR}/VERSION" PLECTRIFY_VERSION LIMIT_COUNT 1)
if (NOT PLECTRIFY_VERSION MATCHES "^[0-9]+\\.[0-9]+\\.[0-9]+$")
    message(FATAL_ERROR "VERSION must contain a numeric semantic version (MAJOR.MINOR.PATCH)")
endif()

project(Plectrify VERSION ${PLECTRIFY_VERSION} LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# ---------------------------------------------------------------------------
# JUCE — pulled via FetchContent and pinned to an immutable release commit for reproducible,
# CI-friendly builds. First configure downloads JUCE (a few minutes).
# ---------------------------------------------------------------------------
# The WebView2 SDK is Windows-only: macOS uses the OS-provided WKWebView, which
# needs no SDK package and no runtime installer, and Linux uses WebKitGTK from
# the distribution (libwebkit2gtk-4.1-dev at build time, the runtime library at
# run time).
if (WIN32)
    # Where JUCE's FindWebView2 looks for the Microsoft.Web.WebView2 NuGet package
    # (fetched into third_party/). A plain (non-cache) variable so it reliably
    # overrides any stale/mis-typed cache entry. Enables the embedded Svelte UI.
    set(JUCE_WEBVIEW2_PACKAGE_LOCATION "${CMAKE_CURRENT_SOURCE_DIR}/third_party")

    # third_party/ is gitignored, so fetch and unpack the WebView2 package on first
    # configure — a fresh clone must build without manual bootstrap. A .nupkg is a
    # plain zip already in the build/native/... layout JUCE's FindWebView2 expects.
    # (The ASIO SDK stays manual: it is licence-gated and must not be automated.)
    set(PLECTRIFY_WEBVIEW2_VERSION "1.0.3485.44")
    set(_webview2_dir "${CMAKE_CURRENT_SOURCE_DIR}/third_party/Microsoft.Web.WebView2.${PLECTRIFY_WEBVIEW2_VERSION}")
    if (NOT EXISTS "${_webview2_dir}/build/native/include/WebView2.h")
        set(_webview2_nupkg "${CMAKE_CURRENT_BINARY_DIR}/Microsoft.Web.WebView2.${PLECTRIFY_WEBVIEW2_VERSION}.nupkg")
        message(STATUS "Plectrify: fetching Microsoft.Web.WebView2 ${PLECTRIFY_WEBVIEW2_VERSION} NuGet package")
        file(DOWNLOAD
            "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/${PLECTRIFY_WEBVIEW2_VERSION}"
            "${_webview2_nupkg}"
            EXPECTED_HASH SHA256=bc09150b179246ac90189649b13be8e6b11b3ac200e817e18df106e1f3cf489e
            STATUS _webview2_download_status)
        list(GET _webview2_download_status 0 _webview2_download_code)
        if (NOT _webview2_download_code EQUAL 0)
            message(FATAL_ERROR "Plectrify: WebView2 package download failed (${_webview2_download_status}). "
                                "Fetch it manually into third_party/ — see AGENTS.md 'Optional dependencies'.")
        endif()
        file(ARCHIVE_EXTRACT INPUT "${_webview2_nupkg}" DESTINATION "${_webview2_dir}")
        file(REMOVE "${_webview2_nupkg}")
    endif()
endif()

include(FetchContent)
find_package(Git REQUIRED)

FetchContent_Declare(
    JUCE
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG        2cdfca8feb300fb424002ba2c2751569e5bacb64 # JUCE 8.0.14
    GIT_SHALLOW    TRUE
    # The dependency is pinned. Once populated, avoid a Git update + patch
    # cycle on every configure; clean build trees still clone and patch once.
    UPDATE_DISCONNECTED TRUE
    # Small guarded host-side fixes JUCE 8.0.14 needs, applied at fetch
    # time. Each platform-specific patch is applied on every OS anyway,
    # because the patched tree is what the release scripts publish as
    # corresponding source: one tree, one answer to "what was this built from".
    #   - webview2-zoom: 8.0.14 does not expose WebView2's zoom settings
    #     through its Options API (Windows).
    #   - vst3-no-mac-content-scale: JUCE reports a content scale factor to
    #     hosted VST3s on macOS, where the interface does not apply, which
    #     halves the UI of any plugin that believes it (macOS).
    #   - vst3-scale-before-attach: JUCE reports the real scale a message loop
    #     after attaching the view, so a plugin that reads it once - while
    #     building its UI - draws the whole editor at 1:1 (Windows, Linux).
    #   - no-double-escape-url: the mac web-view backend re-escapes URLs that
    #     already carry percent-escapes (macOS).
    #   - graph-host-owned-bypass: a bypass the host requested is enforced by
    #     the graph instead of being delegated to the plugin's own exported
    #     bypass parameter, which some plugins export but ignore (both OSes).
    #   - linux-webkit-gpu: the WebKitGTK backend hard-codes software
    #     rendering, so the whole UI is rasterised on the CPU (Linux).
    #   - linux-webkit-render-device: WebKit falls back to software on
    #     NVIDIA's proprietary driver, so render on a Mesa GPU when the
    #     machine has one (Linux).
    #   - linux-webkit-persistent-cookies: the WebKitGTK backend keeps cookies
    #     in memory only, so every new browser window starts signed out; a
    #     browser that names a user-data folder now keeps them there (Linux).
    #   - linux-alsa-duplex-prefill: a duplex ALSA device starts with an empty
    #     playback buffer, so every block is written where the hardware is
    #     already reading - steady crackle on a USB interface until a reopen
    #     happens to land on a better phase (Linux).
    #   - midi-input-connected(-decl): MidiInput::isConnected(), so a
    #     Bluetooth MIDI controller that reconnects at the same identifier is
    #     reopened instead of silently left unsubscribed (all OSes; the
    #     declaration and definition are one patch per file).
    #   - linux-webkit-versioned-sonames: the WebKitGTK backend dlopens the
    #     unversioned .so names only -dev packages provide, so an installed
    #     .deb showed a black window; it now opens the sonames and reports a
    #     backend that cannot load instead of failing silently (Linux).
    #   - linux-alsa-midi1-client: the ALSA MIDI client registers as MIDI 2.0,
    #     so the kernel folds bank select (CC 0/32) into program changes and a
    #     pedal sending CC 0 is never heard; register as MIDI 1.0 (Linux).
    PATCH_COMMAND  "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-disable-webview2-zoom.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-vst3-no-mac-content-scale.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-vst3-scale-before-attach.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-no-double-escape-url.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-graph-host-owned-bypass.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-linux-webkit-gpu.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-linux-webkit-render-device.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-linux-webkit-persistent-cookies.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-linux-alsa-duplex-prefill.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-jack-buffer-size.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-no-zero-block-spin.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-midi-input-connected-decl.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-midi-input-connected.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-linux-webkit-versioned-sonames.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-vst2-speaker-arrangement-size.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-vst2-pin-properties-padding.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-vst2-scale-before-open.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-vst2-midi-key-name-storage.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-linux-webkit-utf8-ipc.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-linux-webkit-clipboard.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
           COMMAND "${CMAKE_COMMAND}"
                   "-DGIT_EXECUTABLE=${GIT_EXECUTABLE}"
                   "-DPATCH_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/juce-linux-alsa-midi1-client.patch"
                   "-DSOURCE_DIR=<SOURCE_DIR>"
                   -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/ApplyPatch.cmake"
)
FetchContent_MakeAvailable(JUCE)

# ---------------------------------------------------------------------------
# Legacy plugin hosting (.dll on Windows, .vst bundles on macOS, .so on Linux)
# ---------------------------------------------------------------------------
# JUCE's hosting code for the VST2-era binary interface is complete but needs
# the interface header, and Steinberg withdrew that SDK in 2018 and licenses it
# to nobody. FST (Free Studio Technology, IEM Graz, GPLv3+) is a reverse-engineered
# description of the same interface, written without the SDK, and it ships
# drop-in `fst/aeffect.h` / `fst/aeffectx.h` shims that define the names JUCE
# expects. Header-only, so this is a fetch and an include path, no target.
#
# Three rules travel with this, all for the same reason — "VST" is Steinberg's
# registered trademark and the interface itself is theirs to name:
#   1. Nothing Steinberg-named is ever checked into this repo. FST lands in
#      build*/_deps like JUCE, and the two one-line forwarding headers JUCE's
#      include paths need are generated into the build tree below.
#   2. The feature is never called "VST2" or "VST" anywhere a user reads:
#      "plugins" when generic, the file extension when specific, "VST3" only
#      for VST3 itself (see AGENTS.md, *Legacy plugins*).
#   3. It is one switch. PLECTRIFY_HOST_LEGACY_PLUGINS=OFF builds the app
#      exactly as before, which is the whole withdrawal plan should it ever
#      be needed.
# The release scripts' provenance gate checks this pin like JUCE's and records
# it in the manifest; the corresponding-source archive carries the tree.
option(PLECTRIFY_HOST_LEGACY_PLUGINS
    "Also host VST2-era .dll/.vst/.so plugins, through the FST header" ON)

if (PLECTRIFY_HOST_LEGACY_PLUGINS)
    FetchContent_Declare(
        FST
        GIT_REPOSITORY https://git.iem.at/zmoelnig/FST.git
        GIT_TAG        30f49e6fe97cb822eaadcc6e1ae9941d004bff54 # FST 0.177.0
        # Not shallow: a depth-1 clone of a bare commit hash leans on the server
        # allowing fetch-by-SHA, and the whole repository is a few hundred KB.
        UPDATE_DISCONNECTED TRUE
        # Only the header is wanted. FST's own CMakeLists builds its test
        # plugins and looks for a JUCE package; naming a directory that does
        # not exist makes FetchContent clone without configuring it (the same
        # trick the NAM dependencies below use).
        SOURCE_SUBDIR  plectrify-unpack-only
    )
    FetchContent_MakeAvailable(FST)

    # JUCE includes <pluginterfaces/vst2.x/aeffect.h> and aeffectx.h — the
    # SDK's layout. FST keeps its shims at fst/aeffect.h, so forward the two
    # names from a generated directory rather than renaming anything in the
    # fetched tree (which the provenance gate requires untouched).
    set(PLECTRIFY_LEGACY_PLUGIN_INCLUDE_DIR "${CMAKE_BINARY_DIR}/legacy-plugin-include")
    foreach(_hdr aeffect.h aeffectx.h)
        file(WRITE "${PLECTRIFY_LEGACY_PLUGIN_INCLUDE_DIR}/pluginterfaces/vst2.x/${_hdr}"
            "// Generated by CMakeLists.txt: forwards to FST's reverse-engineered header.\n"
            "#include \"${fst_SOURCE_DIR}/fst/${_hdr}\"\n")
    endforeach()
endif()

# ---------------------------------------------------------------------------
# The standalone guitar-rig host application.
# ---------------------------------------------------------------------------
# Per-platform arguments for juce_add_gui_app. Windows links the WebView2
# loader; macOS declares its bundle identity, the microphone-permission plist
# entry (without which macOS silently denies audio input — a guitar rig's whole
# point), and the hardened runtime notarization requires. The
# disable-library-validation entitlement is what lets a hardened-runtime
# process load third-party VST3 code not signed by our team. Linux asks JUCE
# for its two optional system libraries: WebKitGTK for the embedded UI (without
# NEEDS_WEB_BROWSER JUCE compiles the browser out there) and libcurl, because
# JUCE's own socket fallback speaks plain HTTP and every URL Plectrify fetches —
# catalogue, packages, TONE3000 — is HTTPS.
if (WIN32)
    set(PLECTRIFY_PLATFORM_APP_ARGS NEEDS_WEBVIEW2 TRUE)
elseif (APPLE)
    set(PLECTRIFY_PLATFORM_APP_ARGS
        MICROPHONE_PERMISSION_ENABLED TRUE
        MICROPHONE_PERMISSION_TEXT "Plectrify processes your guitar signal live, so it needs access to your audio interface's input."
        HARDENED_RUNTIME_ENABLED TRUE
        HARDENED_RUNTIME_OPTIONS com.apple.security.device.audio-input com.apple.security.cs.disable-library-validation)
else()
    set(PLECTRIFY_PLATFORM_APP_ARGS NEEDS_WEB_BROWSER TRUE NEEDS_CURL TRUE)
endif()

juce_add_gui_app(Plectrify
    PRODUCT_NAME "Plectrify"
    # On every platform, not just macOS: without it JUCE derives one from
    # COMPANY_NAME, and "60 Cycle" has a space in it.
    BUNDLE_ID io.github.60cycle.plectrify
    COMPANY_NAME "60 Cycle"
    VERSION      "${PROJECT_VERSION}"
    ICON_BIG     "${CMAKE_CURRENT_SOURCE_DIR}/Assets/PlectrifyIcon.png"
    ICON_SMALL   "${CMAKE_CURRENT_SOURCE_DIR}/Assets/PlectrifyIconSmall.png"
    ${PLECTRIFY_PLATFORM_APP_ARGS})

# Replace the .icns JUCE derives from ICON_BIG/ICON_SMALL with a full macOS
# icon ladder built from the same artwork — every representation the OS asks
# for, sized onto Apple's icon grid. See cmake/MakeMacAppIcon.cmake for why the
# generated one is not good enough. This overwrites JUCE's copy inside the
# bundle after the target's own resources land, and before either the run or
# the release script codesigns, so the icon is inside the seal like any other
# bundle resource.
if (APPLE)
    set(PLECTRIFY_MAC_ICON_DIR "${CMAKE_CURRENT_BINARY_DIR}/PlectrifyAppIcon")
    set(PLECTRIFY_MAC_ICNS "${PLECTRIFY_MAC_ICON_DIR}/AppIcon.icns")

    add_custom_command(
        OUTPUT  "${PLECTRIFY_MAC_ICNS}"
        COMMAND "${CMAKE_COMMAND}"
                "-DSOURCE_PNG=${CMAKE_CURRENT_SOURCE_DIR}/Assets/PlectrifyIcon.png"
                "-DOUTPUT_ICNS=${PLECTRIFY_MAC_ICNS}"
                "-DWORK_DIR=${PLECTRIFY_MAC_ICON_DIR}"
                -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/MakeMacAppIcon.cmake"
        DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/Assets/PlectrifyIcon.png"
                "${CMAKE_CURRENT_SOURCE_DIR}/cmake/MakeMacAppIcon.cmake"
        COMMENT "Plectrify: building the macOS icon ladder"
        VERBATIM)

    add_custom_target(PlectrifyMacAppIcon DEPENDS "${PLECTRIFY_MAC_ICNS}")
    add_dependencies(Plectrify PlectrifyMacAppIcon)

    add_custom_command(TARGET Plectrify POST_BUILD
        COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${PLECTRIFY_MAC_ICNS}"
                "$<TARGET_BUNDLE_CONTENT_DIR:Plectrify>/Resources/AppIcon.icns"
        VERBATIM)
endif()

# Embed the same artwork used by the executable resource so JUCE can also
# render it in the app's custom, non-native title bar — plus the wordmark face
# that bar sets the title in (the same Chakra Petch 600 the website's logo
# uses, as a TTF because JUCE cannot read the site's woff2).
juce_add_binary_data(PlectrifyAssets
    HEADER_NAME "PlectrifyAssets.h"
    NAMESPACE   "PlectrifyAssets"
    SOURCES
        Assets/ChakraPetch-SemiBold.ttf
        Assets/PlectrifyIcon.png
        Assets/PlectrifyIconSmall.png)

# Sources shared by every target that embeds the engine — the standalone app
# and the VST3 plugin. The standalone shell (Main.cpp, MainComponent.cpp,
# WindowLookAndFeel.cpp) and the plugin's processor/editor stay per-target;
# everything else is the one engine both of them run.
set(PLECTRIFY_ENGINE_SOURCES
    Source/app/BuildInfo.cpp
    Source/app/EngineWebView.cpp
    Source/app/LinuxWindowState.cpp
    Source/app/LooperSessionStore.cpp
    Source/app/MidiInputManager.cpp
    Source/app/PlectrifyEngine.cpp
    Source/app/WindowPlacement.cpp
    Source/app/WindowPlacementNative.cpp
    Source/app/WindowsWindowState.cpp
    Source/audio/LooperProcessor.cpp
    Source/audio/MetronomeProcessor.cpp
    Source/audio/RackProcessor.cpp
    Source/audio/TunerDetector.cpp
    Source/plugins/PluginManager.cpp
    Source/plugins/PluginScanWorker.cpp
    Source/plugins/Catalogue.cpp
    Source/plugins/CatalogueInstaller.cpp
    Source/rackui/NativeWindowCaptureLinux.cpp
    Source/rackui/NativeWindowCaptureWindows.cpp
    Source/rackui/BackgroundImageStore.cpp
    Source/rackui/PluginEditorWindow.cpp
    Source/rackui/PluginThumbnailStore.cpp
    Source/tone3000/NamStateCodec.cpp
    Source/tone3000/Tone3000Auth.cpp
    Source/tone3000/Tone3000BrowserWindow.cpp
    Source/tone3000/Tone3000Client.cpp
    Source/tone3000/Tone3000Library.cpp
    Source/tone3000/Tone3000SelectUrl.cpp
    Source/tone3000/Tone3000Service.cpp
    Source/tone3000/Tone3000WindowState.cpp)

# The drawer thumbnails' screen read-back on macOS is Objective-C++; the other
# two are guarded .cpp files that compile to nothing elsewhere. Clang takes the
# language from the extension, so this needs no OBJCXX language of its own.
if(APPLE)
    list(APPEND PLECTRIFY_ENGINE_SOURCES Source/rackui/NativeWindowCaptureMac.mm)
endif()

# Deliberately not in PLECTRIFY_ENGINE_SOURCES: backing up and resetting the
# per-user data root (HostCapabilities::backup) and installing an update from
# inside the app (HostCapabilities::selfUpdate) are standalone-only features,
# so the plugin neither offers nor compiles them.
target_sources(Plectrify PRIVATE
    ${PLECTRIFY_ENGINE_SOURCES}
    Source/app/Main.cpp
    Source/app/MainComponent.cpp
    Source/app/WindowLookAndFeel.cpp
    Source/backup/AppReset.cpp
    Source/backup/BackupArchive.cpp
    Source/update/UpdateInstaller.cpp
    Source/update/UpdateManifest.cpp)

# ---------------------------------------------------------------------------
# Build provenance for the About dialog's diagnostics: commit, dirty flag and
# build time, regenerated on every build so the report never claims a commit the
# exe was not built from. Only BuildInfo.cpp includes the generated header, so a
# new commit costs one small recompile plus the relink.
# ---------------------------------------------------------------------------
# Base URL of the published plugin catalogue (see
# `pnpm --dir packaging setup-r2`, which creates the bucket and prints this).
# A cache variable so pointing a build at a custom domain — or a fork at its own
# bucket — needs no source edit. Note this only says *where* the catalogue is:
# what makes it trustworthy is the signature checked against the key compiled
# into Catalogue.cpp, so a wrong URL here cannot become a security
# problem, only a broken download.
#
# A custom domain on the bucket rather than its `pub-<hash>.r2.dev` dev URL,
# because this string is compiled in and therefore permanent for every build
# that carries it: the dev URL is rate limited, and it names the *bucket*, so
# recreating or moving that bucket would strand every installer ever shipped.
# The dev URL stays enabled and keeps serving the builds up to v0.1.0 that have
# it baked in — see R2_PUBLIC_BASE in packaging/scripts/pack.ts, which is the
# same address for the tooling half and must be kept in step with this.
set(PLECTRIFY_CATALOGUE_URL
    "https://cdn.plectrify.com/plugins/v1"
    CACHE STRING "Base URL of the published plugin catalogue")

# ---------------------------------------------------------------------------
# TONE3000. The client id is the *publishable* half of an API key and is meant
# to be embedded in a client application, so it lives here rather than in a
# secret: it identifies the OAuth client, it authorises nothing on its own, and
# PKCE is what proves a code may be redeemed. The `t3k_cs_` secret key is a
# server-only credential — Plectrify has no server, needs none, and must never
# carry one.
#
# Deliberately not in catalogue.json: that file is a signed trust root about
# *binaries*, an OAuth client id is app identity, and a build that cannot reach
# R2 must still be able to sign in.
#
# The Debug URI's port is *not* the Vite dev server's (see scripts/devServer.ts)
# and must not be made to follow it: this URI is registered against the client
# id at TONE3000, and the window vetoes the navigation before it loads, so
# nothing ever has to be listening there.
#
# The redirect URI only has to be *accepted* by TONE3000 and registered against
# the key — the app intercepts the navigation before it loads, so it never has
# to resolve. Localhost is allowed for development, which is why the two
# configurations differ; the release URI is a real prerendered page in site/ so
# the fallback path (see Tone3000BrowserWindow) has somewhere to land.
set(PLECTRIFY_TONE3000_CLIENT_ID
    "t3k_pub_2v0r7-_nE2VNyk8knetlfMqnIwTdEZR3"
    CACHE STRING "TONE3000 publishable OAuth client id")
set(PLECTRIFY_TONE3000_API
    "https://www.tone3000.com"
    CACHE STRING "TONE3000 API base URL")
set(PLECTRIFY_TONE3000_REDIRECT_URI
    "https://plectrify.com/oauth/tone3000"
    CACHE STRING "TONE3000 redirect URI registered against the client id (release)")
set(PLECTRIFY_TONE3000_REDIRECT_URI_DEBUG
    "http://localhost:5173/oauth/tone3000"
    CACHE STRING "TONE3000 redirect URI used by Debug builds")

set(PLECTRIFY_BUILD_INFO_DIR "${CMAKE_CURRENT_BINARY_DIR}/generated")
add_custom_target(PlectrifyBuildInfo
    BYPRODUCTS "${PLECTRIFY_BUILD_INFO_DIR}/PlectrifyBuildInfo.h"
    COMMAND ${CMAKE_COMMAND}
            "-DSOURCE_DIR=${CMAKE_CURRENT_SOURCE_DIR}"
            "-DTEMPLATE_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/PlectrifyBuildInfo.h.in"
            "-DOUTPUT_FILE=${PLECTRIFY_BUILD_INFO_DIR}/PlectrifyBuildInfo.h"
            -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/WriteBuildInfo.cmake"
    COMMENT "Plectrify: stamping build provenance"
    VERBATIM)
# The header must exist before the first build, or the initial compile of
# BuildInfo.cpp races the custom target. (Each engine target's dependency on
# PlectrifyBuildInfo is added by plectrify_configure_target below.)
execute_process(COMMAND ${CMAKE_COMMAND}
    "-DSOURCE_DIR=${CMAKE_CURRENT_SOURCE_DIR}"
    "-DTEMPLATE_FILE=${CMAKE_CURRENT_SOURCE_DIR}/cmake/PlectrifyBuildInfo.h.in"
    "-DOUTPUT_FILE=${PLECTRIFY_BUILD_INFO_DIR}/PlectrifyBuildInfo.h"
    -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/WriteBuildInfo.cmake")

# ---------------------------------------------------------------------------
# One configuration for every engine-carrying target — the standalone app and
# the VST3 plugin. Both compile PLECTRIFY_ENGINE_SOURCES, so their include
# paths, compile definitions and link libraries must be identical: a
# definition present on one and not the other is an ODR hazard in the shared
# objects. Per-target facts stay outside this function — JUCE_ASIO (app-only;
# a DAW owns the driver), the shell/plugin sources, and the plugin's format
# arguments.
# ---------------------------------------------------------------------------
function(plectrify_configure_target target)
    juce_generate_juce_header(${target})
    add_dependencies(${target} PlectrifyBuildInfo)

    # Keep Visual Studio's F5 debugger on the native host. With Debugger Type
    # set to Auto, VS may attach its JavaScript debugger to msedgewebview2.exe
    # and stop the entire app on WebView2's internal debug breaks. The custom
    # property sheet imports the developer's normal platform user props before
    # applying this one project-specific setting.
    if (MSVC)
        set_target_properties(${target} PROPERTIES
            VS_USER_PROPS "${CMAKE_CURRENT_SOURCE_DIR}/cmake/Plectrify.user.props")
    endif()

    # Vertical slices — each feature folder is on the include path so
    # cross-slice #include "Header.h" keeps working without long relative
    # paths.
    target_include_directories(${target} PRIVATE
        Source/app
        Source/audio
        Source/backup
        Source/plugins
        Source/rackui
        Source/tone3000
        Source/update
        "${PLECTRIFY_BUILD_INFO_DIR}")

    # Windows-only build switches. None of these may leak onto other
    # platforms: the WebView2/WinRT symbols are meaningless outside Windows
    # (macOS renders the UI in the OS-provided WKWebView and talks CoreAudio
    # and CoreMIDI natively). JUCE_ASIO deliberately is NOT here — it belongs
    # to the standalone alone, since a hosted plugin never opens a driver and
    # its About diagnostics must not claim ASIO support it cannot use.
    if (WIN32)
        target_compile_definitions(${target} PRIVATE
            JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1  # NEEDS_WEBVIEW2 links the static loader
            PLECTRIFY_DISABLE_WEBVIEW2_ZOOM=1  # rack zoom is UI-owned; disable WebView2 page/pinch zoom
            # MIDI runs on the legacy Win32 (winmm) backend only. JUCE 8.0.14's
            # WinRT/UMP backends corrupt the heap on current Windows 11 builds
            # (the OS-side Windows MIDI Services rework), so with WINRT off and
            # JUCE_USE_WINDOWS_MIDI_SERVICES left at its default of 0 that code
            # is never compiled and the backend factory falls through to winmm.
            # Devices are opened only by MidiInputManager (the standalone
            # shell); AudioDeviceManager's MIDI machinery is still bypassed —
            # see audioSetupFromXml.
            JUCE_USE_WINRT_MIDI=0)
    endif()

    # JUCE's URL is curl-backed on Linux or HTTP-only; Windows and macOS use
    # the OS stack and keep curl out (see NEEDS_CURL above).
    if (CMAKE_SYSTEM_NAME STREQUAL "Linux")
        target_compile_definitions(${target} PRIVATE JUCE_USE_CURL=1)
    else()
        target_compile_definitions(${target} PRIVATE JUCE_USE_CURL=0)
    endif()

    # Legacy (.dll/.vst/.so) hosting: JUCE's own format class, compiled against
    # FST instead of Steinberg's SDK — see the FST block above for the rules.
    if (PLECTRIFY_HOST_LEGACY_PLUGINS)
        # SYSTEM, like JUCE's own modules: FST flags the interface details it
        # has not documented yet with `#pragma GCC warning` and uses flexible
        # array members, and a build that prints six FST warnings per
        # configuration drowns the warnings that are ours.
        target_include_directories(${target} SYSTEM PRIVATE "${PLECTRIFY_LEGACY_PLUGIN_INCLUDE_DIR}")
        target_compile_definitions(${target} PRIVATE
            JUCE_PLUGINHOST_VST=1
            PLECTRIFY_HOST_LEGACY_PLUGINS=1)
    else()
        target_compile_definitions(${target} PRIVATE
            JUCE_PLUGINHOST_VST=0
            PLECTRIFY_HOST_LEGACY_PLUGINS=0)
    endif()

    target_compile_definitions(${target} PRIVATE
        JUCE_PLUGINHOST_VST3=1          # host VST3 plugins
        JUCE_PLUGINHOST_LADSPA=0
        JUCE_WEB_BROWSER=1              # host the embedded Svelte UI
        # Debug-only source-tree fallback for serving ui/dist. Release binaries
        # must not bake a dev-machine path; they serve only the staged ui/
        # directory — next to the executable on Windows (scripts/run.windows.ts
        # stages it there), inside the bundle at Contents/Resources/ui on macOS
        # (scripts/run.macos.ts stages it). The same fallback is what lets a
        # Debug plugin build run with no staging at all.
        $<$<CONFIG:Debug>:PLECTRIFY_UI_DIST_DIR="${CMAKE_CURRENT_SOURCE_DIR}/ui/dist">
        # Debug-only: read the plugin catalogue straight from the source
        # tree, so editing the JSON and restarting is the whole dev loop — no
        # upload, no cache to clear, no network.
        #
        # This path is UNSIGNED. Release builds must reach a parsed catalogue only
        # through signature verification, so the bypass is a compile-time symbol
        # that does not exist outside Debug — never a runtime flag, setting or env
        # var, any of which would let a downgrade attack switch verification off.
        $<$<CONFIG:Debug>:PLECTRIFY_CATALOGUE_FILE="${CMAKE_CURRENT_SOURCE_DIR}/packaging/catalogue.json">
        # Debug-only: where the shipped plugins would be. A release stages them
        # beside the executable (inside the bundle on macOS); a Debug build has no
        # such layout, so it looks here instead — drop NeuralAmpModeler.vst3 into
        # third_party/plugins/ to exercise what a shipped install actually has.
        # Gitignored like the rest of third_party/, and simply absent otherwise, in
        # which case the dev loop finds whatever is installed on the machine.
        $<$<CONFIG:Debug>:PLECTRIFY_BUNDLED_PLUGIN_DIR="${CMAKE_CURRENT_SOURCE_DIR}/third_party/plugins">
        # Debug-only: patch packs are read from their sources in the repo before
        # the installed copy under the shared content root, so authoring one is
        # "edit patch.json and restart" instead of build, publish, install. The
        # override is per package id and read-only, exactly like the installed
        # root it shadows; a pack with no folder here is unaffected. See the
        # *Installed patches* section of AGENTS.md for the asset caveat.
        $<$<CONFIG:Debug>:PLECTRIFY_CONTENT_SOURCE_DIR="${CMAKE_CURRENT_SOURCE_DIR}/packaging/content">
        PLECTRIFY_CATALOGUE_URL="${PLECTRIFY_CATALOGUE_URL}"
        # TONE3000. The redirect URI differs per configuration because localhost is
        # always accepted for development, which keeps the dev loop independent of
        # whatever is deployed to plectrify.com. Both must be listed under the key's
        # allowed redirect URIs, or OAuth refuses them.
        PLECTRIFY_TONE3000_CLIENT_ID="${PLECTRIFY_TONE3000_CLIENT_ID}"
        PLECTRIFY_TONE3000_API="${PLECTRIFY_TONE3000_API}"
        $<$<CONFIG:Debug>:PLECTRIFY_TONE3000_REDIRECT_URI="${PLECTRIFY_TONE3000_REDIRECT_URI_DEBUG}">
        $<$<NOT:$<CONFIG:Debug>>:PLECTRIFY_TONE3000_REDIRECT_URI="${PLECTRIFY_TONE3000_REDIRECT_URI}">
        JUCE_APPLICATION_NAME_STRING="$<TARGET_PROPERTY:${target},JUCE_PRODUCT_NAME>"
        JUCE_APPLICATION_VERSION_STRING="$<TARGET_PROPERTY:${target},JUCE_VERSION>")

    target_link_libraries(${target} PRIVATE
        juce::juce_audio_utils          # AudioDeviceSelectorComponent, AudioProcessorPlayer
        juce::juce_audio_processors      # plugin hosting + AudioProcessorGraph
        juce::juce_audio_devices
        juce::juce_gui_extra
        juce::juce_cryptography          # SHA256 for asset pins, RSAKey for manifest signatures
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_lto_flags
        juce::juce_recommended_warning_flags)

    if (CMAKE_SYSTEM_NAME STREQUAL "Linux")
        # Xlib for LinuxWindowState: JUCE cannot tell when the window manager
        # has maximised a window, so its _NET_WM_STATE is read directly. Same
        # libX11 JUCE dlopens, so one copy in the process either way.
        find_package(X11 REQUIRED)
        target_link_libraries(${target} PRIVATE X11::X11)
    endif()

    if (WIN32)
        # GetProcessMemoryInfo for the status-bar RAM readout.
        target_link_libraries(${target} PRIVATE psapi)

        # Release builds emit a PDB. Without one, a field crash is an Event Log
        # entry with a raw offset and nothing to map it to — access violations in
        # installed builds were undiagnosable. /Zi + /DEBUG cost nothing at
        # runtime and do not reduce optimisation; /OPT:REF,ICF restores the
        # dead-stripping that /DEBUG would otherwise turn off. The release script
        # archives the PDB beside the installer (never inside it) so any dump or
        # fault offset from that build stays symbolisable.
        target_compile_options(${target} PRIVATE $<$<CONFIG:Release>:/Zi>)
        target_link_options(${target} PRIVATE $<$<CONFIG:Release>:/DEBUG /OPT:REF /OPT:ICF>)
    endif()
endfunction()

plectrify_configure_target(Plectrify)

# ASIO — low-latency Windows audio, the driver a live guitar rig wants. The
# standalone alone: a hosted plugin never opens a driver, and its About
# diagnostics must not claim ASIO support. JUCE bundles the Steinberg ASIO 2.3
# headers under juce_audio_devices/native/asio, so no external SDK download is
# needed: JUCE_ASIO_USE_EXTERNAL_SDK stays at its default of 0 and the bundled
# header is used. The resulting binary is subject to Steinberg's ASIO SDK
# licence terms.
if (WIN32)
    target_compile_definitions(Plectrify PRIVATE JUCE_ASIO=1)
endif()

# JACK — Linux's ASIO, for the same reason and with the same app-only scope.
# JUCE dlopens libjack at run time, so a machine without it simply lists ALSA
# alone; on a current desktop the library is PipeWire's, which serves JACK
# clients alongside everything else on the sound server. ALSA is JUCE's
# default and needs no switch.
if (CMAKE_SYSTEM_NAME STREQUAL "Linux")
    target_compile_definitions(Plectrify PRIVATE JUCE_JACK=1)
endif()

# The window-chrome assets (title-bar wordmark font, icons) are the shell's
# alone — the plugin has no JUCE-drawn chrome.
target_link_libraries(Plectrify PRIVATE PlectrifyAssets)

# ---------------------------------------------------------------------------
# The VST3 plugin: the same engine hosted inside a DAW. Shares
# PLECTRIFY_ENGINE_SOURCES and the whole configuration function with the app;
# only the thin processor/editor pair in Source/plugin/ is its own. The same
# per-user data root means rigs, patches, installed packages and the TONE3000
# account are shared with the standalone by construction.
# ---------------------------------------------------------------------------
if (WIN32)
    set(PLECTRIFY_PLATFORM_PLUGIN_ARGS NEEDS_WEBVIEW2 TRUE)
elseif (APPLE)
    # Hardened runtime + disable-library-validation mirror the app: the
    # signing itself is release plumbing, but the arguments must be here so a
    # signed build keeps the ability to load third-party VST3 code. (Note the
    # DAW process's own entitlements are what actually govern library loading
    # at runtime — every mainstream host disables validation.)
    set(PLECTRIFY_PLATFORM_PLUGIN_ARGS
        HARDENED_RUNTIME_ENABLED TRUE
        HARDENED_RUNTIME_OPTIONS com.apple.security.device.audio-input com.apple.security.cs.disable-library-validation)
else()
    # The app's two Linux system libraries, for the same reasons.
    set(PLECTRIFY_PLATFORM_PLUGIN_ARGS NEEDS_WEB_BROWSER TRUE NEEDS_CURL TRUE)
endif()

# AU exists for Logic and GarageBand, the mainstream hosts that load no other
# format; every other mac DAW takes the VST3. Windows and Linux have no AU at all.
if (APPLE)
    set(PLECTRIFY_PLUGIN_FORMATS VST3 AU)
else()
    set(PLECTRIFY_PLUGIN_FORMATS VST3)
endif()

juce_add_plugin(PlectrifyPlugin
    PRODUCT_NAME "Plectrify"
    BUNDLE_ID io.github.60cycle.plectrify.plugin
    COMPANY_NAME "60 Cycle"
    VERSION      "${PROJECT_VERSION}"
    FORMATS ${PLECTRIFY_PLUGIN_FORMATS}
    PLUGIN_MANUFACTURER_CODE Plct
    PLUGIN_CODE Pfy1
    VST3_CATEGORIES Fx
    # A plain effect (aufx), overriding JUCE's default for a MIDI-wanting
    # plugin (aumf, "MIDI-controlled Effect"): Logic files aumf units outside
    # the Audio FX menu on audio tracks — the one place a guitar rig must
    # appear. The cost is that Logic delivers no MIDI to an aufx, so MIDI
    # learn works in VST3 hosts and not there; discoverability wins. auval
    # notes the pairing ("implements MusicDeviceMIDIEvent but is of type
    # 'aufx'") and passes.
    AU_MAIN_TYPE kAudioUnitType_Effect
    IS_SYNTH FALSE
    NEEDS_MIDI_INPUT TRUE              # rig/scene switching, MIDI learn — from the host track
    NEEDS_MIDI_OUTPUT FALSE
    IS_MIDI_EFFECT FALSE
    COPY_PLUGIN_AFTER_BUILD FALSE      # the dev loop / release scripts place the bundle
    # juce_vst3_helper generates moduleinfo.json by LOADING the built plugin at
    # build time — which would spin up WebView2 statics and the engine inside
    # the build. Opt out; the plugin loads fine without the fast-scan manifest.
    VST3_AUTO_MANIFEST FALSE
    ${PLECTRIFY_PLATFORM_PLUGIN_ARGS})

target_sources(PlectrifyPlugin PRIVATE
    ${PLECTRIFY_ENGINE_SOURCES}
    Source/plugin/PluginProcessor.cpp
    Source/plugin/PluginEditor.cpp)

# There has never been a VST2 Plectrify, so the VST3 keeps its own parameter-ID
# scheme instead of emulating a VST2 predecessor's — the alternative trips the
# plugin client's parameter-automation-conflict guard.
target_compile_definitions(PlectrifyPlugin PRIVATE JUCE_VST3_CAN_REPLACE_VST2=0)

plectrify_configure_target(PlectrifyPlugin)

# The Release PDB flags again, on the format target this time. juce_add_plugin
# splits the plugin in two: PlectrifyPlugin is a shared-code static library
# (where the function's /Zi lands, correctly — that is where the sources
# compile), but the DLL is linked by PlectrifyPlugin_VST3, and link options on
# a static library reach no linker. Without this the Release .vst3 has no PDB
# and a DAW-side field crash is an unmappable offset; the release script gates
# on exactly that.
if (WIN32)
    target_link_options(PlectrifyPlugin_VST3 PRIVATE $<$<CONFIG:Release>:/DEBUG /OPT:REF /OPT:ICF>)
endif()

# ---------------------------------------------------------------------------
# Neural Amp Modeler for Linux (Source/namplugin/). Upstream's plugin is built on
# iPlug2, which has no Linux target, and Plectrify ships NAM because every
# TONE3000 tone is a capture for it — so on Linux the same DSP is wrapped in a
# JUCE VST3 of our own. It is a separate plugin with no engine sources, built
# here only so one configure produces everything a Linux release stages.
#
# The DSP is fetched at exactly the commits NAM v0.7.15 pins as submodules, as
# hash-checked archives (no submodule recursion, nothing floating). SOURCE_SUBDIR
# names a directory that does not exist so FetchContent only unpacks: their own
# CMakeLists build test tools we have no use for.
#
# PRODUCT_NAME is upstream's PLUG_NAME on purpose: patches, the drawer and the
# TONE3000 slice find NAM by name, so this is the name that makes every one of
# them work unchanged. Manufacturer and class id are ours.
# ---------------------------------------------------------------------------
if (CMAKE_SYSTEM_NAME STREQUAL "Linux")
    FetchContent_Declare(NeuralAmpModelerCore
        URL      https://github.com/sdatkinson/NeuralAmpModelerCore/archive/9c7b185de346fe0725dea537bcee4bc38b5bb6d6.tar.gz
        URL_HASH SHA256=e10ab1f1bb3b28623508c26cd143c8f10bdd5571b3cf725c56c70dc67cde3398
        DOWNLOAD_EXTRACT_TIMESTAMP TRUE
        SOURCE_SUBDIR plectrify-unpack-only)
    FetchContent_Declare(AudioDSPTools
        URL      https://github.com/sdatkinson/AudioDSPTools/archive/0827c6c2fc0deced568536142ea86f189e0b98a1.tar.gz
        URL_HASH SHA256=2557d2ee58481b1bafa63e528b9c6f2b2ae67adb2f55e2c1d13c90ea99b420d5
        DOWNLOAD_EXTRACT_TIMESTAMP TRUE
        SOURCE_SUBDIR plectrify-unpack-only)
    FetchContent_Declare(Eigen
        URL      https://gitlab.com/libeigen/eigen/-/archive/ed8cda3ce4cb9d12640f9236fed968655a93b604/eigen-ed8cda3ce4cb9d12640f9236fed968655a93b604.tar.gz
        URL_HASH SHA256=64a7514025aafeaa8c613870f3cd395fb98b8687fe3d2b64b1392fba59c4d9e2
        DOWNLOAD_EXTRACT_TIMESTAMP TRUE
        SOURCE_SUBDIR plectrify-unpack-only)
    FetchContent_MakeAvailable(NeuralAmpModelerCore AudioDSPTools Eigen)

    juce_add_plugin(PlectrifyNam
        PRODUCT_NAME "NeuralAmpModeler"
        COMPANY_NAME "60 Cycle"
        BUNDLE_ID io.github.60cycle.plectrify.nam
        VERSION      "0.7.15"
        FORMATS VST3
        PLUGIN_MANUFACTURER_CODE Plct
        PLUGIN_CODE Pnam
        VST3_CATEGORIES Fx Distortion
        IS_SYNTH FALSE
        NEEDS_MIDI_INPUT FALSE
        NEEDS_MIDI_OUTPUT FALSE
        IS_MIDI_EFFECT FALSE
        COPY_PLUGIN_AFTER_BUILD FALSE
        VST3_AUTO_MANIFEST FALSE)
    juce_generate_juce_header(PlectrifyNam)

    # NAM's own DSP as an OBJECT library whose objects go straight into the
    # VST3 module. Not merely into PlectrifyNam: that is JUCE's shared-code
    # *static* library, and NAM registers its model architectures (WaveNet,
    # LSTM, ...) from static initialisers nothing references — so the linker
    # drops them from an archive and every capture then fails to load with
    # "No config parser registered for architecture".
    file(GLOB PLECTRIFY_NAM_CORE_SOURCES CONFIGURE_DEPENDS
        "${neuralampmodelercore_SOURCE_DIR}/NAM/*.cpp"
        "${neuralampmodelercore_SOURCE_DIR}/NAM/wavenet/*.cpp")
    add_library(PlectrifyNamDsp OBJECT
        Source/namplugin/ToneStack.cpp
        ${PLECTRIFY_NAM_CORE_SOURCES}
        "${audiodsptools_SOURCE_DIR}/dsp/dsp.cpp"
        "${audiodsptools_SOURCE_DIR}/dsp/ImpulseResponse.cpp"
        "${audiodsptools_SOURCE_DIR}/dsp/NoiseGate.cpp"
        "${audiodsptools_SOURCE_DIR}/dsp/RecursiveLinearFilter.cpp"
        "${audiodsptools_SOURCE_DIR}/dsp/wav.cpp")
    set_target_properties(PlectrifyNamDsp PROPERTIES POSITION_INDEPENDENT_CODE ON)

    # NeuralAmpModelerCore is C++20; none of these targets shares sources with
    # the C++17 engine, so they can simply have their own standard. That has to
    # include JUCE's VST3 wrapper target: it compiles JUCE headers into the same
    # module, and std::atomic<float> is a different type under C++17 and C++20,
    # which made every JUCE parameter class an ODR violation at link time.
    target_compile_features(PlectrifyNam_VST3 PRIVATE cxx_std_20)

    # No STB_GNU_UNIQUE symbols, so two copies of this module can share a
    # process. GCC marks every function-local static of an inline function
    # (NAM's ConfigParserRegistry::instance(), JUCE's singletons) as unique,
    # and the dynamic loader then binds every loaded copy of the library to the
    # *first* copy's object. A second NeuralAmpModeler.so — another
    # installation's bundled copy, which the shared scan cache can name
    # (the .deb's /opt one beside a dev tree's, or the standalone's beside
    # the DAW plugin's) — then registered its architectures into the first
    # copy's registry, whose duplicate check throws from a static
    # initialiser: an uncaught exception inside dlopen, and the host aborts.
    # Only a copy built with this flag is safe beside another, so two builds
    # predating it still collide. GCC only; Clang emits none.
    foreach(nam_target PlectrifyNam PlectrifyNamDsp PlectrifyNam_VST3)
        target_compile_options(${nam_target} PRIVATE $<$<CXX_COMPILER_ID:GNU>:-fno-gnu-unique>)
    endforeach()

    foreach(nam_target PlectrifyNam PlectrifyNamDsp)
        target_compile_features(${nam_target} PRIVATE cxx_std_20)
        target_include_directories(${nam_target} PRIVATE Source/namplugin)
        # Third-party headers: SYSTEM, so our warning flags do not judge them.
        target_include_directories(${nam_target} SYSTEM PRIVATE
            "${neuralampmodelercore_SOURCE_DIR}"
            "${audiodsptools_SOURCE_DIR}"
            "${neuralampmodelercore_SOURCE_DIR}/Dependencies/nlohmann"
            "${eigen_SOURCE_DIR}")
        # Upstream's own build switch (NeuralAmpModeler-win.props).
        target_compile_definitions(${nam_target} PRIVATE NAM_ENABLE_A2_FAST)
        # Optimised in every configuration. A model is Eigen maths that is many
        # times slower at -O0 with Eigen's asserts on, so a Debug NAM — which
        # is what the dev loop stages — crackled at any playable buffer size.
        # This is third-party DSP nobody steps through; Debug is for our code.
        target_compile_options(${nam_target} PRIVATE $<$<CONFIG:Debug>:-O2>)
        target_compile_definitions(${nam_target} PRIVATE $<$<CONFIG:Debug>:EIGEN_NO_DEBUG>)
    endforeach()

    target_sources(PlectrifyNam PRIVATE
        Source/namplugin/NamPluginProcessor.cpp
        Source/namplugin/NamPluginEditor.cpp)
    target_sources(PlectrifyNam_VST3 PRIVATE $<TARGET_OBJECTS:PlectrifyNamDsp>)
    target_compile_definitions(PlectrifyNam PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_VST3_CAN_REPLACE_VST2=0)
    target_link_libraries(PlectrifyNam PRIVATE
        juce::juce_audio_utils
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_lto_flags)
endif()

# Focused synthetic-signal coverage for the tuner DSP. This remains a separate
# target so normal application builds do not pull test code into the host.
include(CTest)
if (BUILD_TESTING)
    juce_add_console_app(PlectrifyTests PRODUCT_NAME "Plectrify Tests")
    juce_generate_juce_header(PlectrifyTests)
    target_sources(PlectrifyTests PRIVATE
        Source/audio/TunerDetector.cpp
        Tests/audio/TunerDetectorTests.cpp)
    target_include_directories(PlectrifyTests PRIVATE Source/audio)
    target_compile_definitions(PlectrifyTests PRIVATE JUCE_USE_CURL=0)
    target_link_libraries(PlectrifyTests PRIVATE
        juce::juce_audio_basics
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.TunerDetector COMMAND PlectrifyTests)

    # Headless topology tests for the rack graph (slot order, connection
    # rebuilding, split-position arithmetic). Separate target so the tuner
    # tests keep their minimal link footprint.
    juce_add_console_app(PlectrifyRackTests PRODUCT_NAME "Plectrify Rack Tests")
    juce_generate_juce_header(PlectrifyRackTests)
    target_sources(PlectrifyRackTests PRIVATE
        Source/audio/LooperProcessor.cpp
        Source/audio/MetronomeProcessor.cpp
        Source/audio/RackProcessor.cpp
        Source/audio/TunerDetector.cpp
        Tests/audio/RackProcessorTests.cpp)
    target_include_directories(PlectrifyRackTests PRIVATE Source/audio)
    target_compile_definitions(PlectrifyRackTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0          # keep the console target free of WebView2
        JUCE_PLUGINHOST_VST3=0)     # dummy in-memory plugins only
    target_link_libraries(PlectrifyRackTests PRIVATE
        juce::juce_audio_processors
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.RackProcessor COMMAND PlectrifyRackTests)

    # The noise gate against synthetic signals: a tone above the threshold
    # passes at unity, hum below it is pushed down the slope, a stopped note
    # waits out the hold and fades at the release rate, and a disabled gate
    # is a no-op. Header-only DSP, so this links the bare basics.
    juce_add_console_app(PlectrifyNoiseGateTests PRODUCT_NAME "Plectrify Noise Gate Tests")
    juce_generate_juce_header(PlectrifyNoiseGateTests)
    target_sources(PlectrifyNoiseGateTests PRIVATE Tests/audio/NoiseGateTests.cpp)
    target_include_directories(PlectrifyNoiseGateTests PRIVATE Source/audio)
    target_compile_definitions(PlectrifyNoiseGateTests PRIVATE JUCE_USE_CURL=0)
    target_link_libraries(PlectrifyNoiseGateTests PRIVATE
        juce::juce_audio_basics
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.NoiseGate COMMAND PlectrifyNoiseGateTests)

    # The looper's state machine and audio path: toggle cycle, record/playback
    # fidelity, overdub summing and the amortized undo snapshot — all against
    # the bare processor, no graph involved.
    juce_add_console_app(PlectrifyLooperTests PRODUCT_NAME "Plectrify Looper Tests")
    juce_generate_juce_header(PlectrifyLooperTests)
    target_sources(PlectrifyLooperTests PRIVATE
        Source/audio/LooperProcessor.cpp
        Tests/audio/LooperProcessorTests.cpp)
    target_include_directories(PlectrifyLooperTests PRIVATE Source/audio)
    target_compile_definitions(PlectrifyLooperTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0)
    target_link_libraries(PlectrifyLooperTests PRIVATE
        juce::juce_audio_processors
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.LooperProcessor COMMAND PlectrifyLooperTests)

    # The plugin catalogue's trust boundary: manifest validation,
    # signature verification, which archive entries may be unpacked and where
    # they may land. All pure functions, so this runs offline.
    juce_add_console_app(PlectrifyCatalogueTests PRODUCT_NAME "Plectrify Catalogue Tests")
    juce_generate_juce_header(PlectrifyCatalogueTests)
    target_sources(PlectrifyCatalogueTests PRIVATE
        Source/plugins/Catalogue.cpp
        Tests/plugins/CatalogueTests.cpp)
    target_include_directories(PlectrifyCatalogueTests PRIVATE Source/plugins)
    target_compile_definitions(PlectrifyCatalogueTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0
        # The real authoring file, so the shipped parser is tested against what
        # is actually published rather than only against fixtures. The JSON and
        # this parser are edited independently; `pnpm --dir packaging validate`
        # checks the file against the TypeScript rules, and this checks it
        # against the C++ ones.
        PLECTRIFY_REAL_CATALOGUE="${CMAKE_CURRENT_SOURCE_DIR}/packaging/catalogue.json")
    target_link_libraries(PlectrifyCatalogueTests PRIVATE
        juce::juce_cryptography
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.Catalogue COMMAND PlectrifyCatalogueTests)

    # Backup, restore and reset: which zip entries may be written into the data
    # root, the manifest's version ceiling, a full write/read round trip over
    # two temporary trees, and what a scheduled reset removes and spares. The
    # entry allow-list is a trust boundary of the same kind as the catalogue's
    # — the destination is the web page's file sandbox — so it is compiled with
    # Catalogue.cpp, whose isSafeArchiveEntryName it builds on rather than
    # restating.
    juce_add_console_app(PlectrifyBackupTests PRODUCT_NAME "Plectrify Backup Tests")
    juce_generate_juce_header(PlectrifyBackupTests)
    target_sources(PlectrifyBackupTests PRIVATE
        Source/backup/AppReset.cpp
        Source/backup/BackupArchive.cpp
        Source/plugins/Catalogue.cpp
        Tests/backup/BackupArchiveTests.cpp)
    target_include_directories(PlectrifyBackupTests PRIVATE Source/backup Source/plugins)
    target_compile_definitions(PlectrifyBackupTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0)
    target_link_libraries(PlectrifyBackupTests PRIVATE
        juce::juce_cryptography
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.Backup COMMAND PlectrifyBackupTests)

    # The TONE3000 integration's one piece of surgery on an opaque plugin
    # state: repointing Neural Amp Modeler at a downloaded capture. Pure
    # string/buffer work, so it runs offline and with no plugin installed —
    # the synthetic cases always run, and any state captured from a real NAM
    # and dropped into Tests/tone3000/fixtures is checked as well.
    juce_add_console_app(PlectrifyNamStateTests PRODUCT_NAME "Plectrify NAM State Tests")
    juce_generate_juce_header(PlectrifyNamStateTests)
    target_sources(PlectrifyNamStateTests PRIVATE
        Source/tone3000/NamStateCodec.cpp
        Tests/tone3000/NamStateCodecTests.cpp)
    target_include_directories(PlectrifyNamStateTests PRIVATE Source/tone3000)
    target_compile_definitions(PlectrifyNamStateTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0
        PLECTRIFY_TONE3000_FIXTURE_DIR="${CMAKE_CURRENT_SOURCE_DIR}/Tests/tone3000/fixtures")
    target_link_libraries(PlectrifyNamStateTests PRIVATE
        # For AudioProcessor::copyXmlToBinary/getXmlFromBinary — the codec goes
        # through JUCE's own pair rather than reimplementing the envelope.
        juce::juce_audio_processors
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.NamStateCodec COMMAND PlectrifyNamStateTests)

    # TONE3000's OAuth rules: the PKCE derivation, the authorize URL and the
    # callback checks that decide whether a sign-in is this app's to redeem.
    juce_add_console_app(PlectrifyTone3000AuthTests PRODUCT_NAME "Plectrify TONE3000 Auth Tests")
    juce_generate_juce_header(PlectrifyTone3000AuthTests)
    target_sources(PlectrifyTone3000AuthTests PRIVATE
        Source/tone3000/Tone3000Auth.cpp
        Tests/tone3000/Tone3000AuthTests.cpp)
    target_include_directories(PlectrifyTone3000AuthTests PRIVATE Source/tone3000)
    target_compile_definitions(PlectrifyTone3000AuthTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0)
    target_link_libraries(PlectrifyTone3000AuthTests PRIVATE
        juce::juce_cryptography
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.Tone3000Auth COMMAND PlectrifyTone3000AuthTests)

    # Where a TONE3000 download lands and what it is called: the id-only naming
    # every patch's plugin state depends on, and the two guards that keep a
    # network-supplied id or URL from naming a file outside the download root.
    juce_add_console_app(PlectrifyTone3000LibraryTests PRODUCT_NAME "Plectrify TONE3000 Library Tests")
    juce_generate_juce_header(PlectrifyTone3000LibraryTests)
    target_sources(PlectrifyTone3000LibraryTests PRIVATE
        Source/tone3000/Tone3000Library.cpp
        Source/tone3000/Tone3000SelectUrl.cpp
        Source/tone3000/Tone3000WindowState.cpp
        Source/app/WindowPlacement.cpp
        Tests/tone3000/Tone3000LibraryTests.cpp)
    # Source/app for AppPaths.h, which the slice's Debug-only window trace
    # writes through — the same per-user root the app itself uses.
    target_include_directories(PlectrifyTone3000LibraryTests PRIVATE Source/tone3000 Source/app)
    target_compile_definitions(PlectrifyTone3000LibraryTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0)
    target_link_libraries(PlectrifyTone3000LibraryTests PRIVATE
        juce::juce_core
        # juce_graphics for juce::Rectangle alone — the window-placement rule is
        # geometry, and it is tested without a screen.
        juce::juce_graphics
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.Tone3000Library COMMAND PlectrifyTone3000LibraryTests)

    # A manual probe, deliberately NOT registered with add_test: it loads a real
    # Neural Amp Modeler into the process to prove the plugin accepts a state
    # whose model path we rewrote. `ctest` stays offline and plugin-free —
    # scanning is user-triggered in Plectrify and must be here too. Run it by hand
    # after bumping NAM (see the release procedure in packaging/AGENTS.md):
    #   PlectrifyNamStateProbe <NeuralAmpModeler.vst3> <capture.nam> [fixture dir]
    juce_add_console_app(PlectrifyNamStateProbe PRODUCT_NAME "Plectrify NAM State Probe")
    juce_generate_juce_header(PlectrifyNamStateProbe)
    target_sources(PlectrifyNamStateProbe PRIVATE
        Source/tone3000/NamStateCodec.cpp
        Tests/tone3000/NamStateProbe.cpp)
    target_include_directories(PlectrifyNamStateProbe PRIVATE Source/tone3000)
    target_compile_definitions(PlectrifyNamStateProbe PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=1
        # NAM stages its model off the message thread, so the probe has to pump
        # the loop while it waits. Safe in a console tool; never in the app.
        JUCE_MODAL_LOOPS_PERMITTED=1)
    target_link_libraries(PlectrifyNamStateProbe PRIVATE
        juce::juce_audio_processors
        juce::juce_audio_utils
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)

    # A manual probe, deliberately NOT registered with add_test: it loads a real
    # third-party VST3 to answer whether bypassing it the way the rack does
    # (Node::setBypassed -> the plugin's own kIsBypass parameter, if exported)
    # actually silences its effect. See Tests/audio/BypassProbe.cpp.
    #   PlectrifyBypassProbe <plugin.vst3>
    juce_add_console_app(PlectrifyBypassProbe PRODUCT_NAME "Plectrify Bypass Probe")
    juce_generate_juce_header(PlectrifyBypassProbe)
    target_sources(PlectrifyBypassProbe PRIVATE
        Tests/audio/BypassProbe.cpp)
    target_compile_definitions(PlectrifyBypassProbe PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=1
        # The probe pumps the loop after setting the bypass parameter, the same
        # licence NamStateProbe has. Safe in a console tool; never in the app.
        JUCE_MODAL_LOOPS_PERMITTED=1)
    target_link_libraries(PlectrifyBypassProbe PRIVATE
        juce::juce_audio_processors
        juce::juce_audio_utils
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)

    # A manual probe for the older single-file plugin format, likewise NOT a
    # CTest: scans, instantiates and runs a real .dll / .vst / .so the way the
    # app would and prints what it finds — or, for a file that yields nothing,
    # what PluginBinary.h would tell the user. See Tests/plugins/LegacyPluginProbe.cpp.
    #   PlectrifyLegacyPluginProbe <plugin file>
    if (PLECTRIFY_HOST_LEGACY_PLUGINS)
        juce_add_console_app(PlectrifyLegacyPluginProbe PRODUCT_NAME "Plectrify Legacy Plugin Probe")
        juce_generate_juce_header(PlectrifyLegacyPluginProbe)
        target_sources(PlectrifyLegacyPluginProbe PRIVATE
            Tests/plugins/LegacyPluginProbe.cpp)
        target_include_directories(PlectrifyLegacyPluginProbe PRIVATE Source/plugins)
        target_include_directories(PlectrifyLegacyPluginProbe SYSTEM PRIVATE
            "${PLECTRIFY_LEGACY_PLUGIN_INCLUDE_DIR}")
        target_compile_definitions(PlectrifyLegacyPluginProbe PRIVATE
            JUCE_USE_CURL=0
            JUCE_WEB_BROWSER=0
            JUCE_PLUGINHOST_VST3=1
            JUCE_PLUGINHOST_VST=1
            JUCE_MODAL_LOOPS_PERMITTED=1)
        target_link_libraries(PlectrifyLegacyPluginProbe PRIVATE
            juce::juce_audio_processors
            juce::juce_audio_utils
            PUBLIC
            juce::juce_recommended_config_flags
            juce::juce_recommended_warning_flags)
    endif()

    # Manual, not a CTest: drives OutOfProcessPluginScanner against real
    # worker processes (the app itself) over the given plugin files, round
    # after round, and compares the rounds — the teardown and attribution
    # races a single scan hides. See Tests/plugins/ScanWorkerProbe.cpp.
    #   PlectrifyScanWorkerProbe <Plectrify executable> <rounds> <plugin file>...
    juce_add_console_app(PlectrifyScanWorkerProbe PRODUCT_NAME "Plectrify Scan Worker Probe")
    juce_generate_juce_header(PlectrifyScanWorkerProbe)
    target_sources(PlectrifyScanWorkerProbe PRIVATE
        Source/plugins/PluginScanWorker.cpp
        Tests/plugins/ScanWorkerProbe.cpp)
    target_include_directories(PlectrifyScanWorkerProbe PRIVATE Source/plugins)
    target_compile_definitions(PlectrifyScanWorkerProbe PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=1
        JUCE_MODAL_LOOPS_PERMITTED=1)
    if (PLECTRIFY_HOST_LEGACY_PLUGINS)
        target_include_directories(PlectrifyScanWorkerProbe SYSTEM PRIVATE
            "${PLECTRIFY_LEGACY_PLUGIN_INCLUDE_DIR}")
        target_compile_definitions(PlectrifyScanWorkerProbe PRIVATE JUCE_PLUGINHOST_VST=1)
    endif()
    target_link_libraries(PlectrifyScanWorkerProbe PRIVATE
        juce::juce_audio_processors
        juce::juce_audio_utils
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)

    # The fixed click generator: timing, subdivisions, accent pattern and
    # transparent passthrough, exercised without the rack graph.
    juce_add_console_app(PlectrifyMetronomeTests PRODUCT_NAME "Plectrify Metronome Tests")
    juce_generate_juce_header(PlectrifyMetronomeTests)
    target_sources(PlectrifyMetronomeTests PRIVATE
        Source/audio/MetronomeProcessor.cpp
        Tests/audio/MetronomeProcessorTests.cpp)
    target_include_directories(PlectrifyMetronomeTests PRIVATE Source/audio)
    target_compile_definitions(PlectrifyMetronomeTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0)
    target_link_libraries(PlectrifyMetronomeTests PRIVATE
        juce::juce_audio_processors
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.Metronome COMMAND PlectrifyMetronomeTests)

    # Auto Standby's idle policy: stage timings and transition ordering, driven
    # by a synthetic clock. Its own target because the controller is header-only
    # and needs nothing but juce_core — no graph, no plugins, no audio.
    juce_add_console_app(PlectrifyStandbyTests PRODUCT_NAME "Plectrify Standby Tests")
    juce_generate_juce_header(PlectrifyStandbyTests)
    target_sources(PlectrifyStandbyTests PRIVATE
        Tests/app/StandbyControllerTests.cpp)
    target_include_directories(PlectrifyStandbyTests PRIVATE Source/app)
    target_compile_definitions(PlectrifyStandbyTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0)
    target_link_libraries(PlectrifyStandbyTests PRIVATE
        juce::juce_audio_basics
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.StandbyController COMMAND PlectrifyStandbyTests)

    # What a first launch opens: which driver family, and how big a block. Both
    # rules are pure functions with no device manager in them, so this target
    # needs nothing but juce_core either.
    juce_add_console_app(PlectrifyAudioSetupTests PRODUCT_NAME "Plectrify Audio Setup Tests")
    juce_generate_juce_header(PlectrifyAudioSetupTests)
    target_sources(PlectrifyAudioSetupTests PRIVATE
        Tests/app/AudioSetupRulesTests.cpp)
    target_include_directories(PlectrifyAudioSetupTests PRIVATE Source/app)
    target_compile_definitions(PlectrifyAudioSetupTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0)
    target_link_libraries(PlectrifyAudioSetupTests PRIVATE
        juce::juce_audio_basics
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.AudioSetupRules COMMAND PlectrifyAudioSetupTests)

    # Why a plugin file the scan found produced no plugin: the PE/ELF/Mach-O
    # header sniffing behind the "Skipped plugins" reasons, on synthetic
    # headers — ctest stays free of third-party binaries.
    juce_add_console_app(PlectrifyPluginBinaryTests PRODUCT_NAME "Plectrify Plugin Binary Tests")
    juce_generate_juce_header(PlectrifyPluginBinaryTests)
    target_sources(PlectrifyPluginBinaryTests PRIVATE
        Tests/plugins/PluginBinaryTests.cpp)
    target_include_directories(PlectrifyPluginBinaryTests PRIVATE Source/plugins)
    target_compile_definitions(PlectrifyPluginBinaryTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0)
    target_link_libraries(PlectrifyPluginBinaryTests PRIVATE
        juce::juce_core
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.PluginBinary COMMAND PlectrifyPluginBinaryTests)

    # The plugin-scan worker's protocol (Source/plugins/PluginScanWorker.h):
    # the command line a worker process is recognised by and the request/reply
    # codec between the app and that process. Pure functions; the process
    # launching itself is exercised by every scan the standalone runs.
    juce_add_console_app(PlectrifyPluginScanWorkerTests PRODUCT_NAME "Plectrify Plugin Scan Worker Tests")
    juce_generate_juce_header(PlectrifyPluginScanWorkerTests)
    target_sources(PlectrifyPluginScanWorkerTests PRIVATE
        Source/plugins/PluginScanWorker.cpp
        Tests/plugins/PluginScanWorkerTests.cpp)
    target_include_directories(PlectrifyPluginScanWorkerTests PRIVATE Source/plugins)
    target_compile_definitions(PlectrifyPluginScanWorkerTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0)     # the codec needs no format
    target_link_libraries(PlectrifyPluginScanWorkerTests PRIVATE
        juce::juce_audio_processors
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.PluginScanWorker COMMAND PlectrifyPluginScanWorkerTests)

    # The scan's ghost-entry rule (Source/plugins/StaleScanEntries.h, issue
    # #94): which known entries a rescan of their file did not find again,
    # against a real KnownPluginList and a file time the test owns.
    juce_add_console_app(PlectrifyStaleScanEntriesTests PRODUCT_NAME "Plectrify Stale Scan Entries Tests")
    juce_generate_juce_header(PlectrifyStaleScanEntriesTests)
    target_sources(PlectrifyStaleScanEntriesTests PRIVATE
        Tests/plugins/StaleScanEntriesTests.cpp)
    target_include_directories(PlectrifyStaleScanEntriesTests PRIVATE Source/plugins)
    target_compile_definitions(PlectrifyStaleScanEntriesTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0
        JUCE_PLUGINHOST_VST3=0)     # the rule needs no format
    target_link_libraries(PlectrifyStaleScanEntriesTests PRIVATE
        juce::juce_audio_processors
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.StaleScanEntries COMMAND PlectrifyStaleScanEntriesTests)

    # The drawer's plugin thumbnails (Source/rackui/PluginThumbnailStore.h):
    # file naming, the blank-capture rule, scaling and a store/list/remove round
    # trip in a temporary folder. The screen read-back itself needs a window
    # on screen and is exercised by opening an editor in the app.
    juce_add_console_app(PlectrifyPluginThumbnailTests PRODUCT_NAME "Plectrify Plugin Thumbnail Tests")
    juce_generate_juce_header(PlectrifyPluginThumbnailTests)
    target_sources(PlectrifyPluginThumbnailTests PRIVATE
        Source/rackui/PluginThumbnailStore.cpp
        Tests/rackui/PluginThumbnailTests.cpp)
    target_include_directories(PlectrifyPluginThumbnailTests PRIVATE Source/rackui)
    target_compile_definitions(PlectrifyPluginThumbnailTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0)
    target_link_libraries(PlectrifyPluginThumbnailTests PRIVATE
        juce::juce_graphics
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.PluginThumbnails COMMAND PlectrifyPluginThumbnailTests)

    # The rack background (Source/rackui/BackgroundImageStore.h,
    # Source/audio/SpectrumTap.h): which file names the web view may serve,
    # how a chosen image is scaled and its preview cropped, the store/list/
    # remove round trip, and the spectrum the live backgrounds react to, fed
    # synthetic tones.
    juce_add_console_app(PlectrifyBackgroundTests PRODUCT_NAME "Plectrify Background Tests")
    juce_generate_juce_header(PlectrifyBackgroundTests)
    target_sources(PlectrifyBackgroundTests PRIVATE
        Source/rackui/BackgroundImageStore.cpp
        Tests/rackui/BackgroundImageTests.cpp)
    target_include_directories(PlectrifyBackgroundTests PRIVATE Source/rackui Source/audio)
    target_compile_definitions(PlectrifyBackgroundTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0)
    target_link_libraries(PlectrifyBackgroundTests PRIVATE
        juce::juce_graphics
        juce::juce_audio_basics
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.BackgroundImages COMMAND PlectrifyBackgroundTests)

    # The rules behind installing an update from inside the app: what a release
    # manifest must say before its installer is downloaded, which version
    # counts as newer, and the command line the installer is run with. Pure
    # functions — the network, the disk and the process live in
    # UpdateInstaller, which is not under test here.
    juce_add_console_app(PlectrifyUpdateManifestTests PRODUCT_NAME "Plectrify Update Manifest Tests")
    juce_generate_juce_header(PlectrifyUpdateManifestTests)
    target_sources(PlectrifyUpdateManifestTests PRIVATE
        Source/update/UpdateManifest.cpp
        Tests/update/UpdateManifestTests.cpp)
    target_include_directories(PlectrifyUpdateManifestTests PRIVATE Source/update)
    target_compile_definitions(PlectrifyUpdateManifestTests PRIVATE
        JUCE_USE_CURL=0
        JUCE_WEB_BROWSER=0)
    target_link_libraries(PlectrifyUpdateManifestTests PRIVATE
        juce::juce_core
        PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
    add_test(NAME Plectrify.UpdateManifest COMMAND PlectrifyUpdateManifestTests)
endif()
