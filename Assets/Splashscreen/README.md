# Plectrify Splashscreen

[Watch the approved animation](Splashscreen.mp4). Use this template for future splash screens, logos and stills.

## Design

The 600 × 600 animation plays once in three seconds at 30 fps. A thin mint pick (`#00FFCC`) turns into view against `#020305`. The white-hot burn follows the single bolt to its tip. The pullback reveals the Chakra Petch SemiBold wordmark from below the frame. The pick and wordmark move together.

Keep the lettering white through the first two seconds. An electrical arc then travels from the **t** to the dot of the **i**, jumps to the **y** and finishes under **fy**. The last quarter second holds the clean mark. Keep the final frame on screen if startup takes longer.

## Rebuild or adapt

Use Blender 5.3, Python 3 with Pillow (including WOFF2 support) and Pycairo, and FFmpeg with libx264. Run from this directory. The Linux commands below keep intermediate files and new exports outside the source tree.

```sh
work=$(mktemp -d)
blender -b Splashscreen.blend -noaudio --python-exit-code 1 -P plates.py -- "$work"
/usr/bin/python3 render.py "$work" "$work/splash.mp4"
/usr/bin/python3 render.py "$work" "$work/logo.png"
/usr/bin/python3 render.py "$work" "$work/arc.png" --frame 69
```

- Edit the pick, bolt and turn in [Splashscreen.blend](Splashscreen.blend). Keep the orthographic camera, the `07 Strike` collection and the `Bolt` curve for the renderer. The scene provides the 3D base.
- [plates.py](plates.py) records the bolt projection and renders 40 clean pick frames. The pick stops moving at frame 40. Reuse these files for changes to lettering or effects.
- [render.py](render.py) adds the burn, sparks, pullback and electrical arcs. It reads the [existing wordmark font](../../site/src/lib/fonts/chakra-petch-latin-600-normal.woff2). The contact points use the nine letters of Plectrify. If the name changes, update the glyph indices in `Wordmark`.
- PNG exports use zero-based frame numbers. The default is frame 89, the final pick and wordmark on the dark background. To make a standalone pick, use the face-on geometry in Blender.

Keep the reference MP4 unchanged when trying variations. Compare the rebuilt video with it before adopting changes.

## In the app

The standalone app shows the splash at every launch: `ui/index.html` puts it up before the page's code loads, and `ui/src/lib/splash.ts` takes it down once the animation has played and the stored settings have arrived, holding the final frame if startup is slower. It is not shown again when the page reloads, and never in the plugin inside a DAW. With reduced motion the final frame shows alone, briefly.

The app plays an animated WebP rather than the MP4, because the Linux web view plays H.264 only if the distribution ships the codec. After changing the MP4, export both files again:

```sh
ffmpeg -i Splashscreen.mp4 -c:v libwebp_anim -quality 82 -compression_level 6 -loop 1 -an ../../ui/public/splash/splash.webp
ffmpeg -sseof -0.04 -i Splashscreen.mp4 -frames:v 1 -c:v libwebp -quality 90 ../../ui/public/splash/splash-still.webp
```

`-loop 1` plays the animation once and leaves it on its last frame. The splash's backdrop in `index.html` is `#020406`, the colour the encoded background decodes to; check it again after a new export, or the picture shows as a box.
