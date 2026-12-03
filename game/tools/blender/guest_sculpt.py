"""Read the Rakan source in its bind pose for guest-tailoring.mjs --blend."""
import array
import sys
from pathlib import Path

import bpy

mesh = bpy.data.objects["Rakan"].data
keys = mesh.shape_keys.key_blocks
source = keys["Jaber · donor shape"].data
fitted = keys[0].data

# Rakan's imported armature uses centimetres. Its GLB's bind mesh is
# normalized to [-1, 1], with 90 cm from the centre to the crown.
def packed(vertices):
    out = array.array("h")
    for vertex in vertices:
        x, y, z = vertex.co
        for value in (x / 90, (z - 90) / 90, -y / 90):
            if abs(value) > 1.00001:
                raise ValueError("Sculpt exceeds the signed-normalized mesh volume")
            out.append(max(-32767, min(32767, round(value * 32767))))
    return out

if len(source) != len(fitted) or any(poly.loop_total != 3 for poly in mesh.polygons):
    raise ValueError("The donor and fitted shape must keep the original triangle topology")
faces = array.array("H", (v for poly in mesh.polygons for v in poly.vertices))
with Path(sys.argv[sys.argv.index("--") + 1]).open("wb") as output:
    for block in (packed(source), packed(fitted), faces):
        if sys.byteorder != "little":
            block.byteswap()
        block.tofile(output)
