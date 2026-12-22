import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, checkEvents, checkReports, withBoundaries, boundaryKey } from '../docs/outages.mjs';

const square = (x, y, d) => [[x,y], [x+d,y], [x+d,y+d], [x,y+d]];
const area = { service: [square(-122.5, 47.4, .4)], networks: [[square(-122.34, 47.6, .01)]] };
const event = {
  title: 'Outage', polygons: {
    rings: [square(-122.4, 47.5, .05), square(-122.39, 47.51, .01), square(-122.3, 47.6, .02)],
  },
};
const point = [-122.37, 47.535];

test('checks separate areas including an unclosed ring', () => {
  assert.equal(checkEvents(point, [event]).event, event);
  assert.equal(checkEvents([-122.29, 47.61], [event]).event, event);
});
test('respects polygon holes', () => {
  assert.equal(checkEvents([-122.385, 47.515], [event]).status, 'clear');
});
test('includes points on the edge', () => {
  assert.equal(checkEvents([-122.4, 47.505], [event]).status, 'outage');
});
test('a valid empty feed means no reports', () => {
  assert.equal(checkEvents(point, []).status, 'clear');
});
test('an incomplete feed never produces a false all-clear', () => {
  for (const data of [null, {}, [{}], [{ polygons: { rings: [] } }], [{ polygons: { rings: [[[1]]] } }]]) {
    assert.equal(checkEvents(point, data).status, 'unknown');
  }
});

test('invalid coordinates, zero-area rings and uncertain boundaries never produce a clear result', () => {
  for (const ring of [[[0,0], [1,1], [2,2]], [[-122,47], [-122,47], [-122,47]],
    [[-900,48], [-900,47], [-899,47]]]) {
    assert.equal(checkEvents(point, [{ polygons: { rings: [ring] } }]).status, 'unknown');
  }
  assert.equal(checkEvents([NaN, 47.6], [event]).status, 'unknown');
});

test('a late match is still found with a failed request and limited concurrency', async () => {
  let running = 0;
  let peak = 0;
  const found = await checkReports(point, pins, 0, async id => {
    running++;
    peak = Math.max(peak, running);
    await new Promise(resolve => setImmediate(resolve));
    running--;
    if (id === 102) throw Error('request failed');
    return id === 110 ? event.polygons : null;
  });
  assert.equal(found.status, 'outage');
  assert.ok(peak <= 4);
});

test('a confirmed outage can finish while unrelated shapes are still pending', async () => {
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const result = checkReports(point, pins, 0, id => id === 101 ? event.polygons : slow);
  const nextTurn = new Promise(resolve => setImmediate(resolve));
  const match = await Promise.race([result, nextTurn]);
  release(null);
  assert.equal(match?.status, 'outage');
});

test('cancelling an outdated lookup stops new downloads and leaves no clear result', async () => {
  let started = 0;
  const result = await checkReports(point, pins, 0, async () => {
    started++;
    return { rings: [square(-122.3, 47.6, .001)] };
  }, () => started > 0);
  assert.equal(result.status, 'unknown');
  assert.equal(started, 1);
});

test('a large incident feed with six changed reports resolves them in one batch', async () => {
  const known = { polygons: { rings: [square(-122.3, 47.6, .001)] } };
  const events = [...Array(520).fill(known), ...pins.slice(0, 6)];
  let started = 0;
  const result = checkReports(point, events, 0, async () => {
    started++;
    return known.polygons;
  });
  assert.equal(started, 6);
  assert.equal((await result).status, 'clear');
});

test('a large backlog uses bounded parallelism and checks every missing report', async () => {
  const many = Array.from({ length: 91 }, (_, id) => ({ ...pins[0], id }));
  let running = 0, peak = 0, completed = 0;
  const match = await checkReports(point, many, 0, async () => {
    peak = Math.max(peak, ++running);
    await new Promise(resolve => setImmediate(resolve));
    running--;
    completed++;
    return { rings: [square(-122.3, 47.6, .001)] };
  });
  assert.equal(peak, 8);
  assert.equal(completed, many.length);
  assert.equal(match.status, 'clear');
});
test('a confirmed outage takes priority over an incomplete record', () => {
  assert.equal(checkEvents(point, [{}, event]).status, 'outage');
});
test('a future planned outage is not an active outage', () => {
  assert.equal(checkEvents(point, [{ ...event, startTime: Date.now() + 600000 }]).status, 'clear');
});
test('checks the service boundary and underground networks', () => {
  assert.equal(coverage(point, area), 'covered');
  assert.equal(coverage([-122, 47.5], area), 'outside');
  assert.equal(coverage([-122.335, 47.605], area), 'network');
});
test('flags uncertain locations near a boundary', () => {
  assert.equal(coverage([-122.49999, 47.5], area), 'edge');
  assert.equal(checkEvents([-122.4001, 47.505], [event], 20).status, 'edge');
});

const pins = Array.from({ length: 10 }, (_, id) => ({
  id: 101 + id, longitude: point[0] + id * .0005, latitude: point[1], numPeople: 1,
}));

test('checks individual boundaries when a busy feed returns only pins', async () => {
  const match = await checkReports(point, pins, 0, async id => id === 101 ? event.polygons : null);
  assert.equal(match.status, 'outage');
  assert.equal(match.event.id, 101);
});

test('only reports clear after checking every area in a pins-only feed', async () => {
  const requests = [];
  const match = await checkReports(point, pins, 0, async id => {
    requests.push(id);
    return { rings: [square(-122.3, 47.6, .001)] };
  });
  assert.equal(match.status, 'clear');
  assert.deepEqual(requests.sort((a, b) => a - b), pins.map(pin => pin.id));
});

test('a distant report can be the only one that covers the address', async () => {
  const match = await checkReports(point, pins, 0, async id => id === 110
    ? event.polygons : { rings: [square(-122.3, 47.6, .001)] });
  assert.equal(match.status, 'outage');
  assert.equal(match.event.id, 110);
});

test('even one missing boundary prevents an all-clear', async () => {
  const match = await checkReports(point, pins, 0, async id => id === 110
    ? null : { rings: [square(-122.3, 47.6, .001)] });
  assert.equal(match.status, 'unknown');
});

test('checks for a large outage even with many closer single-house reports', async () => {
  const large = { ...pins[0], id: 500, latitude: point[1] + .01, numPeople: 2100 };
  const match = await checkReports(point, [...pins, large], 0, async id => id === 500 ? event.polygons : null);
  assert.equal(match.status, 'outage');
});

test('does not need extra requests when a supplied area already matches', async () => {
  const match = await checkReports(point, [event, ...pins], 0, () => assert.fail());
  assert.equal(match.status, 'outage');
});

test('unavailable nearby boundaries leave the result unverified', async () => {
  const match = await checkReports(point, pins, 0, async () => null);
  assert.equal(match.status, 'unknown');
});

test('a complete set of fetched boundaries allows a full check', async () => {
  const match = await checkReports(point, pins.slice(0, 1), 0, async () => ({ rings: [square(-122.3, 47.6, .001)] }));
  assert.equal(match.status, 'clear');
});

const active = { ...pins[0], lastUpdatedTime: 12345, startTime: 12300 };

test('a current boundary index resolves all 539 reports without individual requests', async () => {
  const live = Array.from({ length: 539 }, (_, id) => ({ ...active, id }));
  const outside = [square(-122.3, 47.6, .001)];
  const index = Object.fromEntries(live.map(e => [boundaryKey(e), outside]));
  const result = () => checkReports(point, withBoundaries(live, index), 0, () => assert.fail());
  assert.equal((await result()).status, 'clear');
  index[boundaryKey(live[538])] = event.polygons.rings;
  assert.equal((await result()).event.id, 538);
  live.pop();
  assert.equal((await result()).status, 'clear');
});

test('changed or unversioned reports must use fresh boundaries and keep current metadata', async () => {
  const index = { [boundaryKey(active)]: [square(-122.3, 47.6, .001)] };
  for (const change of [{ id: 200 }, { lastUpdatedTime: 12346 }, { lastUpdatedTime: null },
    { startTime: 12301 }, { latitude: 47.6 }, { numPeople: 5 }]) {
    const report = { ...active, ...change, cause: 'Updated cause' };
    const result = await checkReports(point, withBoundaries([report], index), 0, async () => event.polygons);
    assert.equal(result.status, 'outage');
    assert.equal(result.event.cause, report.cause);
  }
});

test('live polygons override a saved boundary and bad cached data cannot rule out an outage', () => {
  const index = { [boundaryKey(active)]: [square(-122.3, 47.6, .001)] };
  const live = [{ ...active, ...event }];
  assert.equal(checkEvents(point, withBoundaries(live, index)).status, 'outage');
  assert.equal(checkEvents(point, withBoundaries([active], { [boundaryKey(active)]: [[]] })).status, 'unknown');
  assert.equal(checkEvents(point, withBoundaries(null, index)).status, 'unknown');
});
