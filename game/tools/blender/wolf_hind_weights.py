"""Replay the wolf's painted hindquarter weights in metre-space, including duplicated UV vertices.

The CSV stores neutral body-space x/y/z in tenths of a millimetre and joint shares adding up to 65535.
This paint softens the transition from stifle to flank across the original mesh.
The authoring rig calls apply_to_weights before skinning. To update the existing uncompressed authoring
GLB without re-exporting its animation tracks, run this file INPUT.glb OUTPUT.glb. Both paths use the
same paint. The game asset pipeline quantizes these weights and reuses the original mesh and skeleton.
"""
import csv
import json
import struct
import sys
from pathlib import Path

PAINT = Path(__file__).resolve().parents[2] / 'assets-src/animals/wolf_hind_weights.csv'


def position_key(xyz):
    return tuple(round(v * 10000) for v in xyz)


def read_paint():
    paint = {}
    with PAINT.open(newline='') as source:
        for row in csv.DictReader(source):
            key = tuple(int(row[axis]) for axis in ('x', 'y', 'z'))
            shares = dict(field.split('=') for field in row['shares'].split())
            values = {name: int(value) / 65535 for name, value in shares.items()}
            if key in paint or len(values) > 4 or not all(w > 0 for w in values.values()) or abs(sum(values.values()) - 1) > 1e-6:
                raise ValueError(f'invalid wolf paint at {key}')
            paint[key] = values
    return paint


def apply_to_weights(positions, weights):
    paint = read_paint()
    found = set()
    for i, point in enumerate(positions):
        key = position_key(point)
        if key in paint:
            weights[i] = paint[key]
            found.add(key)
    if len(found) != len(paint):
        raise ValueError(f'wolf paint does not match this mesh ({len(paint.keys() - found)} unmatched positions)')


def paint_glb(source, destination):
    data = bytearray(source.read_bytes())
    json_size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + json_size])
    primitive, = doc['meshes'][0]['primitives']
    attrs = primitive['attributes']
    names = [doc['nodes'][i]['name'] for i in doc['skins'][0]['joints']]

    def stream(name, component, arity):
        acc = doc['accessors'][attrs[name]]
        view = doc['bufferViews'][acc['bufferView']]
        if view.get('byteStride') or acc['componentType'] != component or acc['type'] != f'VEC{arity}' or view['buffer'] != 0:
            raise ValueError(f'expected uncompressed Blender {name} data')
        return 28 + json_size + view.get('byteOffset', 0) + acc.get('byteOffset', 0), acc['count']

    pos, count = stream('POSITION', 5126, 3)
    joints, jc = stream('JOINTS_0', 5121, 4)
    weights, wc = stream('WEIGHTS_0', 5126, 4)
    if count != jc or count != wc:
        raise ValueError('wolf skin and position counts differ')
    points = (struct.unpack_from('<3f', data, pos + i * 12) for i in range(count))
    edits = [None] * count
    apply_to_weights(points, edits)
    for i, edit in enumerate(edits):
        if edit is None:
            continue
        ids = [names.index(nm) for nm in edit]
        values = list(edit.values())
        struct.pack_into('<4B', data, joints + 4 * i, *(ids + [0] * (4 - len(ids))))
        struct.pack_into('<4f', data, weights + 16 * i, *(values + [0] * (4 - len(values))))
    destination.write_bytes(data)


if __name__ == '__main__':
    paint_glb(Path(sys.argv[1]), Path(sys.argv[2]))
