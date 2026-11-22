/**
 * Helper for the perf probes (tools/perf/frames.cjs, od.cjs): exposes the bundled THREE namespace as window.__THREE on every
 * harness page (module side effect at registry import). Dev harness only, never in the game bundle. As a scene it does nothing.
 */
import * as THREE from 'three';
window.__THREE = THREE;
export const assets = [];
export async function run() { return { three: THREE.REVISION }; }
