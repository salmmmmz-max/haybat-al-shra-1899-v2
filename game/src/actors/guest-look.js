/** World guest. Jaber keeps his own idle, walk, ride and talk. The missing guest actions
 * use Dhari's clips on the same named skeleton, translated between the two bind poses
 * with the same rotations as tools/assets.mjs/mergeClip. Story actors keep their maps. */
const FILES = ['sand', 'stone', 'samr'];
const assets = 'assets/guest/';
const applied = new WeakMap();

function lendMoves(G, source, target) {
  const existing = new Set(target.animations.map(c => c.name));
  const wanted = ['run', 'steady', 'drink', 'kneel', 'fall', 'getup'];
  source.scene.updateMatrixWorld(true);
  target.scene.updateMatrixWorld(true);
  const correction = new Map();
  function bindCorrection(from, to) {
    if (!from || !to) return target.scene.quaternion.clone().identity();
    if (!correction.has(to)) {
      const src = from.getWorldQuaternion(from.quaternion.clone());
      const dst = to.getWorldQuaternion(to.quaternion.clone());
      correction.set(to, src.invert().multiply(dst));
    }
    return correction.get(to);
  }
  const markers = G.assets.manifest.markers;
  for (const clip of source.animations) {
    if (!wanted.includes(clip.name) || existing.has(clip.name)) continue;
    const copy = clip.clone();
    for (const track of copy.tracks) {
      const [bone, path] = track.name.split('.');
      const src = source.scene.getObjectByName(bone), dst = target.scene.getObjectByName(bone);
      if (!src || !dst) continue;
      const parent = bindCorrection(src.parent, dst.parent).clone().invert();
      const values = track.values;
      if (path === 'quaternion') {
        const rot = dst.quaternion.clone(), correction = bindCorrection(src, dst);
        for (let i = 0; i < values.length; i += 4)
          rot.fromArray(values, i).premultiply(parent).multiply(correction).normalize().toArray(values, i);
      } else if (bone === 'Hips' && path === 'position') {
        const v = dst.position.clone();
        const sy = src.getWorldPosition(v).y, ty = dst.getWorldPosition(v).y;
        const scale = sy > 0 && ty > 0 ? ty / sy : 1;
        for (let i = 0; i < values.length; i += 3)
          v.fromArray(values, i).sub(src.position).applyQuaternion(parent).multiplyScalar(scale).add(dst.position).toArray(values, i);
      }
    }
    target.animations.push(copy);
    if (markers?.dhari?.[clip.name] && markers.jaber) markers.jaber[clip.name] = markers.dhari[clip.name];
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Guest fabric unavailable: ' + src));
    image.src = src;
  });
}

const images = new Map();
function presetImage(preset) {
  if (!images.has(preset)) {
    const loading = loadImage(assets + FILES[preset] + '.webp').catch(error => {
      images.delete(preset); throw error;
    });
    images.set(preset, loading);
  }
  return images.get(preset);
}

export async function prepareGuest(G, character) {
  G.actors.player.modelId = 'jaber';
  const preset = normalizePreset(character);
  const tasks = [G.assets.loadModel('dhari'), G.assets.loadModel('jaber'), presetImage(preset)];
  await Promise.allSettled(tasks);
  const source = G.assets.model('dhari'), target = G.assets.model('jaber');
  if (source && target) lendMoves(G, source, target);
  // beat:start precedes enter(), where the first spawn or stand-in recovery happens.
  const onStart = () => queueMicrotask(() => applyGuestLook(G, G.sys.world?.data.character || character));
  if (!G.actors.player.actor?.root) G.events.once('beat:start', onStart);
}

function normalizePreset(character) {
  return Number.isInteger(character?.preset) && FILES[character.preset] ? character.preset : 0;
}

/** The GLB is a single textured mesh, including skin and equipment. Each derived map
 * changes blue cloth texels within the body-height UV islands. Material shading,
 * map transform/sampler and LOD geometry are shared with the original. */
export async function applyGuestLook(G, character) {
  const actor = G.actors.player.actor, preset = normalizePreset(character);
  if (!actor?.tintable || actor.modelId !== 'jaber') return;
  let state = applied.get(actor);
  if (!state) {
    let mesh;
    actor.root.traverse(node => { if (node.isSkinnedMesh && node.material.map && !mesh) mesh = node; });
    if (!mesh) return;
    actor.setTint(0xffffff); // instance-local cloned material, disposed by the actor
    state = { material: mesh.material, base: mesh.material.map, current: null, desired: -1 };
    applied.set(actor, state);
  }
  if (state.desired === preset) return;
  state.desired = preset;
  let image;
  try { image = await presetImage(preset); }
  catch (error) {
    if (state.desired === preset) state.desired = -1;
    console.warn('[world] guest fabric', error);
    return;
  }
  if (state.desired !== preset || G.actors.player.actor !== actor) return;
  const previous = state.current;
  const texture = state.base.clone();
  // Texture.clone shares Source. Writing .image on that shared object would recolour every Jaber.
  texture.source = new state.base.source.constructor(image);
  texture.needsUpdate = true;
  state.current = texture;
  state.material.map = texture;
  if (previous) previous.dispose();
}
