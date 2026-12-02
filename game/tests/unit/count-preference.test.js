import assert from 'node:assert/strict';
import test from 'node:test';
import { stopped, setSharing } from '../../src/systems/count-preference.js';

function storage(initial) {
  const rows = new Map(Object.entries(initial));
  return { getItem: key => rows.get(key) ?? null, setItem: (key,value) => rows.set(key,value) };
}
const key = 'hs1899.tm.v1';
test('opting out clears pending counts without modifying either journey or accepting the first notice', () => {
  const store = storage({ [key]: '{"v":1,"on":true,"seen":false,"pending":{"st1":1}}',
    'hs1899.save.v1':'story', 'hs1899.world.v1':'world' });
  assert.equal(stopped(store,false), false);
  assert.equal(setSharing(store,false,false), true);
  assert.deepEqual(JSON.parse(store.getItem(key)), {v:1,on:false,seen:false,pending:{}});
  assert.equal(stopped(store,false), true);
  assert.equal(store.getItem('hs1899.save.v1'), 'story');
  assert.equal(store.getItem('hs1899.world.v1'), 'world');
  assert.equal(setSharing(store,true,false), true);
  assert.equal(stopped(store,false), false);
  assert.equal(JSON.parse(store.getItem(key)).seen, false);
});
test('GPC overrides a saved preference and removes queued counts; errors fail closed', () => {
  const store = storage({[key]:'{"v":1,"on":true,"seen":true,"pending":{"tn1":1}}'});
  assert.equal(stopped(store,true), true);
  assert.equal(setSharing(store,true,true), true);
  assert.deepEqual(JSON.parse(store.getItem(key)), {v:1,on:false,seen:true,pending:{}});
  const broken = storage({[key]:'bad'});
  assert.equal(stopped(broken,false), true);
  assert.equal(setSharing(undefined,false,false), false);
  assert.equal(stopped(undefined,false), true);
  const fresh = storage({});
  assert.equal(stopped(fresh,false), false);
  assert.equal(fresh.getItem(key), null);
});
