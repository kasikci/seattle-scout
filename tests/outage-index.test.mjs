import test from 'node:test';
import assert from 'node:assert/strict';
import { makeIndex } from '../scripts/outage-index.mjs';
import { boundaryKey } from '../docs/outages.mjs';

const pin = { id: 21, startTime: 123, lastUpdatedTime: 456 };
const polygons = { rings: [[[-122.3, 47.6], [-122.2, 47.6], [-122.3, 47.7]]] };

test('refreshes only changed geometry and drops obsolete reports', async () => {
  const updated = { ...pin, id: 22, lastUpdatedTime: 789 };
  const initial = await makeIndex([pin, { ...pin, id: 22 }, { ...pin, id: 23 }], {}, async () => polygons);
  const requests = [];
  const next = await makeIndex([pin, updated], initial, async id => {
    requests.push(id);
    return polygons;
  });
  assert.deepEqual(requests, [22]);
  assert.deepEqual(Object.keys(next).sort(), [boundaryKey(pin), boundaryKey(updated)]);
  assert.deepEqual(next[boundaryKey(updated)], polygons.rings);
});

test('a normal full feed seeds the next pin-only response without more requests', async () => {
  const full = await makeIndex([{ ...pin, polygons }], {}, () => assert.fail());
  assert.deepEqual(full[boundaryKey(pin)], polygons.rings);
  const pins = await makeIndex([pin], full, () => assert.fail());
  assert.deepEqual(pins, full);
});

test('missing version or invalid geometry cannot enter a transition index', async () => {
  const incomplete = [{ id: 21, polygons }, { ...pin, polygons: { rings: [] } }];
  assert.deepEqual(await makeIndex(incomplete, {}, () => assert.fail()), {});
});

test('missing, malformed and non-geographic shapes are never published as verified areas', async () => {
  for (const data of [null, { rings: [[]] }, { ...polygons, spatialReference: { wkid: 3857 } }]) {
    assert.deepEqual(await makeIndex([pin], {}, async () => data), {});
  }
});

test('the published snapshot preserves version fields and omits unrelated data',async()=>{
  const {snapshot}=await import('../scripts/outage-index.mjs');
  const row={...pin,longitude:-122.3,latitude:47.6,numPeople:3,polygons,title:'unused',cause:'Tree'};
  const water={features:[{attributes:{OUTAGE_STATUS:'ACTIVE',REASON:'Repair',extra:'unused'},geometry:polygons}]};
  const empty={features:[]};
  const result=snapshot(10,[row],water,[empty,empty,empty]);
  assert.equal(boundaryKey(result.power[0]),boundaryKey(row));
  assert.equal(result.power[0].cause,'Tree');
  assert.equal(result.power[0].polygons,undefined);
  assert.equal(result.water.features[0].attributes.REASON,'Repair');
  assert.doesNotMatch(JSON.stringify(result),/unused/);
  assert.equal(result.at,10);
});

test('missing or truncated live layers cannot become empty city snapshots',async()=>{
  const {snapshot}=await import('../scripts/outage-index.mjs');
  const partial={features:[],exceededTransferLimit:true};
  const result=snapshot(10,[{id:12}],partial,[null,partial,null]);
  assert.equal(result.power,null);
  assert.equal(result.water,null);
  assert.equal(result.snow,null);
});

test('a refresh retries only missing shapes and rejects an unusable index',async()=>{
  const {refreshIndex}=await import('../scripts/outage-index.mjs');
  const reports=[pin,{...pin,id:22}];
  const calls=[];
  const data=await refreshIndex(reports,{},async id=>{
    calls.push(id);
    return id===22 && calls.length===2 ? null : polygons;
  });
  assert.equal(Object.keys(data).length,2);
  assert.deepEqual(calls,[21,22,22]);
  const backlog=Array.from({length:9},(_,id)=>({...pin,id}));
  await assert.rejects(refreshIndex(backlog,{},async()=>null),/incomplete/i);
  assert.deepEqual(await refreshIndex([],{},async()=>null),{});
});

test('snapshot boxes round outward around every verified ring, never a pin or unverified geometry',async()=>{
  const {snapshot}=await import('../scripts/outage-index.mjs');
  const next={...pin,id:22};
  const rings=[...polygons.rings,[[-122.10001,47.21111],[-122.10002,47.8],[-122.09111,47.7]]];
  const index={[boundaryKey(pin)]:rings,[boundaryKey(next)]:[[]]};
  const data=snapshot(10,[pin,next],null,[],index);
  assert.deepEqual(data.power[0].box,[-122300,47211,-122091,47800]);
  assert.equal(data.power[1].box,undefined);
});
