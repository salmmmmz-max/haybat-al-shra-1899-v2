import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS } from '../../src/chapters/levels.js';
import { chooseStraySeed, makeStrayTrail } from '../../src/systems/stray-trail.js';

const dist = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);
function distanceToSegment(p, a, b) {
  const x = b.x-a.x, z = b.z-a.z;
  const u = Math.max(0,Math.min(1,((p.x-a.x)*x+(p.z-a.z)*z)/(x*x+z*z)));
  return Math.hypot(p.x-a.x-u*x,p.z-a.z-u*z);
}
const mainPath = route => [
  ...route.legs.flatMap(leg => [...leg.approach.slice(0,-1), leg.fork]),
  ...route.final,
];
const routes = Array.from({length:512}, (_,s)=>makeStrayTrail((0xffffffff*s/511)>>>0));
const advancedRoutes = Array.from({length:512}, (_,s)=>makeStrayTrail((0xffffffff*s/511)>>>0, 2));

test('a saved seed recreates every bend and both clues at every fork', () => {
  for (const seed of [0,1,17,0x9e3779b9,0xffffffff])
    assert.deepEqual(makeStrayTrail(seed), makeStrayTrail(seed));
});

test('advanced trails resume from their saved seed and compare two camel tracks at both forks', () => {
  for (const seed of [0,1,17,0x9e3779b9,0xffffffff]) {
    const route = makeStrayTrail(seed, 2);
    assert.deepEqual(route, makeStrayTrail(seed, 2));
    assert.notDeepEqual(route, makeStrayTrail(seed, 1));
    assert.ok(route.legs.every(leg => leg.old));
  }
});

test('replay changes the approach, actual fork positions and tracks, including wraparound', () => {
  assert.equal(chooseStraySeed(null,0),0);
  for (const seed of [0,1,7,17,0x9e3779b9,0xffffffff]) {
    const first = makeStrayTrail(seed);
    const second = makeStrayTrail(chooseStraySeed(seed,seed));
    assert.ok(dist(first.legs[0].approach[1],second.legs[0].approach[1])>9);
    assert.ok(dist(first.legs[0].fork,second.legs[0].fork)>22);
    assert.notDeepEqual(first.legs.map(l=>l.bad),second.legs.map(l=>l.bad));
  }
  assert.ok(new Set(routes.map(r=>JSON.stringify(r.legs.map(l=>l.fork)))).size > 500);
});

test('both clue pairs give two distinct, reachable branches and a continuous route', () => {
  // Measured against the map's fixed props, including the shooting outcrops and the lookout.
  const staticProps = LEVELS.camp.props.map(def => {
    const at = LEVELS.camp.pois[def.at];
    return { x: at.x+(def.dx||0), z: at.z+(def.dz||0), r: def.model==='tent' ? 8 : 1.5 };
  });
  staticProps.push({x:60,z:52,r:2.2},{x:90,z:92,r:2},{x:95,z:101,r:2},{x:91,z:110,r:2},
    {x:-189,z:95,r:2},{x:226,z:30,r:2},{x:219,z:58,r:2},{x:231,z:84,r:2},{x:221,z:101,r:2});
  for (const [index, route] of [...routes, ...advancedRoutes].entries()) {
    assert.equal(route.legs.length,2);
    assert.deepEqual(new Set(route.legs.map(l=>l.old)),new Set(index < routes.length ? [true,false] : [true]));
    assert.ok(dist(route.legs[0].approach[0],route.legs[0].fork)<28);
    const paths=[route.final];
    let i=0;
    for (const leg of route.legs) {
      assert.deepEqual(leg.approach.at(-1),leg.fork);
      assert.deepEqual((route.legs[++i]?.approach || route.final)[0],leg.good);
      assert.ok(dist(leg.fork,leg.good)>12 && dist(leg.good,leg.bad)>(index < routes.length ? 13 : 10));
      paths.push(leg.approach,[leg.fork,leg.good],[leg.fork,leg.bad]);
    }
    for (const path of paths) {
      assert.ok(path.every(p=>dist(p,{x:45,z:95})<=326));
      for (let k=1;k<path.length;k++) {
        assert.ok(dist(path[k],path[k-1])>1);
        for (const prop of staticProps) assert.ok(distanceToSegment(prop,path[k-1],path[k])>prop.r);
      }
    }
    const path=mainPath(route), metres=path.slice(1).reduce((n,p,j)=>n+dist(path[j],p),0);
    // Geometry envelope only; in-engine timing is independently measured by the input bot.
    assert.ok(metres>78 && metres<135);
  }
});
