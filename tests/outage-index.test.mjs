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
