/** Private vertex buffers for the world guest. The authored fit is baked by
 * tools/guest-tailoring.mjs. Only sparse changes to Jaber's bind pose ship. */
import { BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute } from 'three';

function ownAttribute(attribute) {
  if (!attribute.isInterleavedBufferAttribute) return attribute.clone();
  const original = attribute.data;
  const data = new InterleavedBuffer(original.array.slice(), original.stride);
  return new InterleavedBufferAttribute(data, attribute.itemSize, attribute.offset, attribute.normalized);
}

function writeVector(attr, vertex, rows, from) {
  const at = vertex * (attr.data?.stride || attr.itemSize) + (attr.offset || 0);
  attr.array[at] = rows[from];
  attr.array[at + 1] = rows[from + 1];
  attr.array[at + 2] = rows[from + 2];
}

export function guestGeometryVariant(data) {
  const rows = new Int16Array(data);
  const vertexCount = rows[0] & 0xffff, rowCount = rows[1] & 0xffff;
  if (!vertexCount || rows.length !== 2 + rowCount * 7) throw new Error('Invalid guest tailoring data');
  const variants = new WeakMap(), surfaces = new WeakMap();
  return original => {
    if (variants.has(original)) return variants.get(original);
    const src = original.attributes.position, normal = original.attributes.normal;
    if (src.count !== vertexCount || !(src.array instanceof Int16Array) || !(normal.array instanceof Int16Array)) return original;
    if (!surfaces.has(src)) {
      const p = ownAttribute(src), n = ownAttribute(normal);
      for (let i = 2; i < rows.length; i += 7) {
        const vertex = rows[i] & 0xffff;
        writeVector(p, vertex, rows, i + 1);
        writeVector(n, vertex, rows, i + 4);
      }
      surfaces.set(src, { position: p, normal: n });
    }
    const geometry = new BufferGeometry();
    for (const [name, attr] of Object.entries(original.attributes)) geometry.setAttribute(name, attr);
    const fitted = surfaces.get(src);
    geometry.setAttribute('position', fitted.position);
    geometry.setAttribute('normal', fitted.normal);
    geometry.setIndex(original.index);
    // Maximum displacement is below .08 in bind coordinates. The actor also has an
    // inflated animated bounding sphere. Never expand the shared donor bounds.
    if (original.boundingBox) geometry.boundingBox = original.boundingBox.clone().expandByScalar(.08);
    if (original.boundingSphere) {
      geometry.boundingSphere = original.boundingSphere.clone();
      geometry.boundingSphere.radius += .08;
    }
    variants.set(original, geometry);
    return geometry;
  };
}
