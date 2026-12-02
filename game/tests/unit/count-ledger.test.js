import assert from 'node:assert/strict';
import test from 'node:test';
import { createLedger, eligible, osFamily, ledgerKey } from '../../src/systems/count-ledger.js';
import { acknowledgeNotice, setSharing } from '../../src/systems/count-preference.js';

function memory() {
  const rows = new Map();
  return { getItem: k => rows.get(k) ?? null, setItem: (k,v) => rows.set(k,v), removeItem: k => rows.delete(k) };
}
const configured = { enabled:true,consent:'optout',hosts:['counts.example'],r:3,sample:1 };
test('production allowlist excludes development, harness, trials, missing configuration and GPC', () => {
  const url = new URL('https://counts.example/');
  assert.equal(eligible(configured,url,false,false),true);
  for (const u of ['https://counts.example/?test=1','https://counts.example/?try=camp','https://counts.example/?dev=1',
    'https://counts.example/harness/api','https://elsewhere.example/','http://counts.example/']) {
    assert.equal(eligible(configured,new URL(u),false,false),false);
  }
  assert.equal(eligible(configured,url,true,false),false);
  assert.equal(eligible(configured,url,false,true),false);
  assert.equal(eligible({...configured,enabled:false},url,false,false),false);
  assert.equal(osFamily({userAgent:'Macintosh',maxTouchPoints:5}),'ios');
  assert.equal(osFamily({userAgent:'Macintosh',maxTouchPoints:1}),'other');
  assert.equal(osFamily({userAgent:'Android',maxTouchPoints:2}),'android');
});

function rig(mode = 's') {
  const store = memory(), session = memory(), packets = [];
  let ms = Date.UTC(2026,1,1,12), status = 204, enabled = true;
  const opts = { mode,store,session,locks:{ request:(_,options,fn) => Promise.resolve().then(() => (fn || options)({})) },
    enabled:() => enabled, os:'ios', release:3, now:() => ms,
    send:async body => { packets.push(structuredClone(body)); return status; } };
  const read = () => JSON.parse(store.getItem(ledgerKey(mode)));
  const client = createLedger(opts);
  return {store,session,packets,opts,read,client,advance:delta => ms+=delta,status:n=>status=n,enabled:v=>enabled=v};
}

test('notice, opt-out and GPC stop sends, and 57 counts split into 20 + 20 + 17 at least 30 s apart', async () => {
  const t=rig(), {client,store,packets}=t;
  await client.mark('df',false); await client.flush();
  assert.equal(t.read(),null); assert.equal(packets.length,0);
  acknowledgeNotice(store,true,false);
  for (let i=0;i<57;i++) await client.mark('df',false);
  await client.flush(); await client.flush();
  assert.deepEqual(packets.map(p=>p.k.df),[20]);
  t.advance(30000); await client.flush(); t.advance(30000); await client.flush();
  assert.deepEqual(packets.map(p=>p.k.df),[20,20,17]);
  assert.deepEqual(Object.keys(packets[0]).sort(),['c','k','m','os','r','v']);
  await client.mark('st1'); setSharing(store,false,false); await client.flush();
  assert.deepEqual(t.read().queue,[]);
  setSharing(store,true,true); await client.mark('df',false); await client.flush();
  assert.deepEqual(t.read().queue,[]); assert.equal(packets.length,3);
});

test('request key cap, temporary failure, 400 and seven-day expiry are applied locally', async () => {
  const t=rig(); acknowledgeNotice(t.store,true,false);
  for (let i=0;i<45;i++) await t.client.mark('bs:1:'+i);
  t.status(503); await t.client.flush();
  assert.equal(Object.keys(t.packets[0].k).length,40);
  t.advance(30000); t.status(400); await t.client.flush();
  assert.equal(t.client.droppedBatches,1);
  t.advance(30000); t.status(429); await t.client.flush();
  assert.equal(Object.keys(t.packets.at(-1).k).length,5);
  t.advance(7*86400000); await t.client.flush(); assert.equal(t.read().queue.length,0);
});

test('world replay means a repeat from another browser session; same-tab reload and camp sleep do not qualify', async () => {
  const t=rig('w'); acknowledgeNotice(t.store,true,false);
  await t.client.active(); await t.client.activity(); await t.client.activity();
  const reload = createLedger(t.opts); await reload.active(); await reload.activity();
  assert.equal(t.read().firsts.ac1,1); assert.equal(t.read().firsts.k5w,undefined);
  assert.equal(t.read().firsts['rd:1'],undefined);
  t.advance(86400000);
  const next = createLedger({...t.opts,session:memory()}); await next.active(); await next.activity();
  assert.equal(t.read().firsts.k5w,1); assert.equal(t.read().firsts['rd:1'],1);
});

test('story firsts, day-zero finish, second session after a defeat, and once-only replay', async () => {
  const t=rig(); acknowledgeNotice(t.store,true,false);
  await t.client.storyStart(false); await t.client.finishStory(); await t.client.storyStart(true); await t.client.storyStart(false);
  await t.client.defeat(); await t.client.hidden(); await t.client.active();
  assert.deepEqual(t.read().firsts,{st1:1,ge1:1,fin0:1,k5s:1});
  await t.client.defeat(); t.advance(59000); await t.client.hidden(); t.advance(86400000);
  const next = createLedger({...t.opts,session:memory()}); await next.active(); await next.flush();
  assert.equal(t.packets[0].k.dfx,1); assert.equal(t.packets[0].k.df,2);
  assert.equal(t.packets[0].k.k4s,undefined);
  assert.equal(t.packets[0].k['rd:1'],1);
});

test('pending events keep their original release after a build update', async () => {
  const t = rig(); acknowledgeNotice(t.store,true,false);
  await t.client.storyStart(false);
  const updated = createLedger({...t.opts,release:4});
  await updated.mark('fi1'); await updated.flush(); t.advance(30000); await updated.flush();
  assert.deepEqual(t.packets.map(b => [b.r,b.k]),[[3,{st1:1}],[4,{fi1:1}]]);
});
