/** Earned belongings in L1. Geometry is prepared with the level, then only shown/hidden.
 * The progress writer commits the achievement before this view reads it.
 */
import * as THREE from 'three';

const views = new WeakMap();
export const COUNCIL_SEAT = { x: 0.8, z: -8.6, yaw: -Math.PI / 2 };

function sadu(width, height) {
  const positions = [], colours = [];
  const palette = [0x78382e, 0xe5d3ab, 0x302722].map(hex => new THREE.Color(hex));
  const triangle = (a, b, c, colour, z = 0) => {
    for (const p of [a, b, c]) {
      positions.push(p[0] * width, p[1] * height, z);
      colours.push(colour.r, colour.g, colour.b);
    }
  };
  const rect = (x0, y0, x1, y1, colour, z) => {
    triangle([x0,y0],[x1,y0],[x1,y1],colour,z);
    triangle([x0,y0],[x1,y1],[x0,y1],colour,z);
  };
  rect(-0.5,-0.5,0.5,0.5,palette[0],0);
  for (const sign of [-1,1]) {
    rect(-0.47, sign * 0.35, 0.47, sign * 0.39, palette[1], 0.002);
    rect(-0.47, sign * 0.43, 0.47, sign * 0.46, palette[2], 0.002);
  }
  for (let i = 0; i < 5; i++) {
    const x = -0.36 + i * 0.18;
    triangle([x-0.075,0],[x,0.22],[x+0.075,0],palette[1],0.003);
    triangle([x-0.075,0],[x+0.075,0],[x,-0.22],palette[1],0.003);
    triangle([x-0.035,0],[x,0.11],[x+0.035,0],palette[2],0.004);
    triangle([x-0.035,0],[x+0.035,0],[x,-0.11],palette[2],0.004);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function setupCampRewards(G, L) {
  const mat = G.shade.patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  const rugGeometry = sadu(1.8, 1.15), tagGeometry = sadu(0.38, 0.48);
  const rug = new THREE.Mesh(rugGeometry, mat);
  rug.name = 'earned-council-rug'; rug.rotation.x = -Math.PI / 2;
  rug.position.set(COUNCIL_SEAT.x, G.world.terrain.heightAt(COUNCIL_SEAT.x, COUNCIL_SEAT.z) + 0.045, COUNCIL_SEAT.z);
  rug.visible = false; G.scene.add(rug);
  const tack = new THREE.Group(); tack.name = 'earned-sadu-mark'; tack.visible = false;
  for (const side of [-1,1]) {
    const mark = new THREE.Mesh(tagGeometry, mat);
    mark.position.set(side * 0.47, -0.35, -0.16); mark.rotation.y = side * Math.PI / 2;
    tack.add(mark);
  }
  const view = { rug, tack };
  views.set(G, view);
  L.own(() => {
    rug.removeFromParent(); tack.removeFromParent(); rugGeometry.dispose(); tagGeometry.dispose(); mat.dispose();
    views.delete(G);
  });
}

export function applyCampRewards(G) {
  const view = views.get(G), W = G.sys.world;
  if (!view || !W) return;
  const rewards = W.progress.camp?.rewards;
  const free = W.progress.stage === 'free';
  view.rug.visible = free && !!rewards?.seat;
  const camel = G.actors.camels.get('rahila');
  if (camel && view.tack.parent !== camel.saddle) camel.saddle.add(view.tack);
  view.tack.visible = free && !!rewards?.sadu;
  if (rewards?.seat && free) {
    const mani = G.actors.npcs.get('mani');
    if (mani) {
      mani.stop(); mani.place(-1.8, -8.2, Math.atan2(COUNCIL_SEAT.x + 1.8, COUNCIL_SEAT.z + 8.2));
      mani.play('sit');
    }
  }
}

/** All interaction is ordinary game input; sitting has a visible stand-up action. */
export function offerCouncilSeat(G, d) {
  if (!G.sys.world.progress.camp?.rewards.seat) return null;
  const W = G.sys.world, pl = G.actors.player;
  let seated = false;
  const handle = G.sys.interact.add({ id: 'w_council_seat', at: COUNCIL_SEAT, radius: 2.1, label: 'w.camp.seat',
    onUse() {
      if (pl.mounted) return;
      seated = !seated;
      if (!seated) { pl.pose(null); handle.setLabel('w.camp.seat'); return; }
      pl.teleport(COUNCIL_SEAT.x, COUNCIL_SEAT.z, COUNCIL_SEAT.yaw); pl.pose('sit');
      handle.setLabel('w.camp.stand');
      G.ui.hud.toast({ who: 'mani', name: G.story.names.mani,
        text: G.t(W.progress.camp.rewards.companion ? 'w.camp.welcomeCompanion' : 'w.camp.welcomeSeat', { name: W.data.character.name || 'يا ضيفنا' }) }, 5);
    } });
  d.onEnd(() => { if (seated) pl.pose(null); });
  d.spawn(child => child.task(() => {
    if (seated && G.input.moveMag > 0.15) { seated = false; pl.pose(null); handle.setLabel('w.camp.seat'); }
    handle.setEnabled(!pl.mounted);
  }));
  return { get seated() { return seated; } };
}
