/** World guest. Jaber keeps his own idle, walk, ride and talk. The missing guest actions
 * and the player's native rifle motion use Dhari's clips, translated between bind poses
 * with the same rotations as tools/assets.mjs/mergeClip. Story actors keep their maps. */
import { guestGeometryVariant } from './guest-tailoring.js';

const FILES = ['sand', 'stone', 'samr'];
const applied = new WeakMap();
const BOWL_AT_MOUTH = 0.63;

export function guestArtUrl(name, extension = 'webp') {
  const version = typeof __BUILD__ === 'undefined' ? 'dev' : __BUILD__;
  return 'assets/guest/' + name + '.' + extension + '?v=' + encodeURIComponent(version);
}

function lendMoves(G, source, target) {
  const models = G.assets.manifest.models, markers = G.assets.manifest.markers;
  // Native player rifle timing follows Dhari's Side_Shot, not Jaber's authored aim.
  // Replace it only in this guest motion map; the NPC's source clips stay intact.
  const motion = { animations: target.animations.filter(c => c.name !== 'aim'), root: { ...models.jaber.root }, markers: { ...markers?.jaber } };
  const existing = new Set(motion.animations.map(c => c.name));
  const wanted = ['run', 'steady', 'drink', 'kneel', 'fall', 'getup', 'kick', 'aim', 'reload'];
  source.scene.updateMatrixWorld(true);
  target.scene.updateMatrixWorld(true);
  const srcHips = source.scene.getObjectByName('Hips'), dstHips = target.scene.getObjectByName('Hips');
  const srcHeight = srcHips?.getWorldPosition(srcHips.position.clone()).y;
  const dstHeight = dstHips?.getWorldPosition(dstHips.position.clone()).y;
  const scale = srcHeight > 0 && dstHeight > 0 ? dstHeight / srcHeight : 1;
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
        for (let i = 0; i < values.length; i += 3)
          v.fromArray(values, i).sub(src.position).applyQuaternion(parent).multiplyScalar(scale).add(dst.position).toArray(values, i);
      }
    }
    motion.animations.push(copy);
    // The baked get-up stores its horizontal travel separately from the joint tracks.
    // Without it the planted foot slides under the guest as his hips rise.
    const travel = models.dhari.root?.[clip.name];
    if (travel) motion.root[clip.name] = travel.map(([t, x, z]) => [t, x * scale, z * scale]);
    if (markers?.dhari?.[clip.name]) motion.markers[clip.name] = markers.dhari[clip.name];
  }
  const kneel = motion.animations.find(clip => clip.name === 'kneel');
  if (kneel) {
    motion.animations.push(...bowlGestures(kneel));
    motion.markers.bowlSip = [{ t: BOWL_AT_MOUTH, k: 'swallow' }];
  }
  return motion;
}

// Poses authored on the kneeling guest. His right palm supports the bowl from
// below, then tips its rim to his mouth. The camel-watering clip is a standing pour.
function bowlGestures(kneel) {
  const arm = {
    RightArm: [[-.27875,-.44332,.20901,.82588], [-.18679,-.38142,.28461,.85943], [-.15979,-.27679,.43165,.84352]],
    RightForeArm: [[.79824,.06926,-.02468,.59783], [.83394,.07640,.12791,.53136], [.78635,.07737,.38488,.47701]],
    RightHand: [[-.50463,.84048,.19457,-.03289], [-.45273,.88930,-.06445,.00449], [-.33782,.84047,-.24038,.34887]],
  };
  const times = [0, .30, BOWL_AT_MOUTH, .98, 1.30, 1.55];
  const hold = [], sip = [];
  for (const track of kneel.tracks) {
    const key = arm[track.name.split('.')[0]];
    if (key && track.name.endsWith('.quaternion')) {
      hold.push(new track.constructor(track.name, [0], key[0]));
      sip.push(new track.constructor(track.name, times, [key[0], key[1], key[2], key[2], key[1], key[0]].flat()));
    } else {
      const rest = track.createInterpolant().evaluate(kneel.duration);
      const still = new track.constructor(track.name, [0], rest);
      hold.push(still); sip.push(still);
    }
  }
  return [new kneel.constructor('bowlHold', 1, hold), new kneel.constructor('bowlSip', 1.55, sip)];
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
    const loading = loadImage(guestArtUrl(FILES[preset])).catch(error => {
      images.delete(preset); throw error;
    });
    images.set(preset, loading);
  }
  return images.get(preset);
}

let tailoring;
function loadTailoring() {
  if (!tailoring) tailoring = fetch(guestArtUrl('fit', 'bin')).then(async response => {
    if (!response.ok) throw new Error('Guest tailoring HTTP ' + response.status);
    return guestGeometryVariant(await response.arrayBuffer());
  }).catch(error => {
    tailoring = null;
    console.warn('[world] guest tailoring', error);
    return null;
  });
  return tailoring;
}

export async function prepareGuest(G, character) {
  G.actors.player.modelId = 'jaber';
  const preset = normalizePreset(character);
  const tasks = [G.assets.loadModel('dhari'), G.assets.loadModel('jaber'), presetImage(preset), loadTailoring()];
  const results = await Promise.allSettled(tasks);
  const source = G.assets.model('dhari'), target = G.assets.model('jaber');
  const variant = results[3].value;
  if (variant) {
    G.actors.player.geometryFor = variant;
    if (target?.mesh) variant(target.mesh.geometry);
  }
  if (source && target) G.actors.player.motion = lendMoves(G, source, target);
  // beat:start precedes enter(), where the first spawn or stand-in recovery happens.
  const onStart = () => queueMicrotask(() => applyGuestLook(G, G.sys.world?.data.character || character));
  if (!G.actors.player.actor?.root) G.events.once('beat:start', onStart);
}

function normalizePreset(character) {
  return Number.isInteger(character?.preset) && FILES[character.preset] ? character.preset : 0;
}

/** Each 1024² preset uses the original character master, including face and equipment.
 * Keep the mesh's UV transform, sampler and lighting when swapping the private map. */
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
    state.material.addEventListener('dispose', () => {
      state.desired = -1;
      state.current?.dispose();
      state.current = null;
    });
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
