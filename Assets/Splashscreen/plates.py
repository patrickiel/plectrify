"""Blender entry point. Project the bolt and render the unmarked pick."""

import json
import sys
from pathlib import Path

import bpy

scene = bpy.context.scene
args = sys.argv[sys.argv.index("--") + 1 :]
destination = Path(args[0])
# An optional second argument scales the 600 px scene, e.g. 200 for the app's
# 1200 px plates (it is drawn 600 CSS px wide on 2x displays).
if len(args) > 1:
    scene.render.resolution_percentage = int(args[1])
bolt = next(
    obj
    for obj in bpy.data.collections["07 Strike"].objects
    if obj.name.startswith("Bolt")
)
motion = {"bolt": [p.co[:2] for p in bolt.data.splines[0].points], "frames": []}
# The pick is stationary after frame 40. Reuse that plate throughout the hold.
scene.frame_end = 40
for frame in range(1, scene.frame_end + 1):
    scene.frame_set(frame)
    m = bolt.matrix_world
    # Convert Blender's XY coordinates to Cairo's downward Y axis.
    motion["frames"].append([m[0][0], -m[1][0], m[0][1], -m[1][1], m[0][3], -m[1][3]])

(destination / "motion.json").write_text(json.dumps(motion))
bolt.hide_render = True
scene.render.use_compositing = False
scene.render.use_persistent_data = True
scene.render.filepath = str(destination) + "/"
bpy.ops.render.render(animation=True)
