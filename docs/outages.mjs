export const feed = 'https://utilisocial.io/datacapable/v2/p/scl/map/events';

function validPoint(point) {
  return Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
}

export function validBoundary(polygons) {
  const rings = polygons?.rings;
  const ref = polygons?.spatialReference;
  if ((ref?.wkid ?? ref?.latestWkid ?? 4326) !== 4326 || !Array.isArray(rings) || !rings.length) return false;
  return rings.every(ring => {
    if (!Array.isArray(ring) || ring.length < 3 || !ring.every(validPoint)) return false;
    // Measure area relative to the first vertex to avoid cancellation for small buildings.
    const [x, y] = ring[0];
    let area = 0;
    for (let i = 2; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      area += (a[0] - x) * (b[1] - y) - (b[0] - x) * (a[1] - y);
    }
    return area !== 0;
  });
}

// Even-odd crossing handles disconnected regions and holes. The feed sometimes
// omits the closing vertex, so always start with the last point in each ring.
function locate([x, y], rings, radius) {
  if (!Array.isArray(rings) || !rings.length) return 'unknown';
  let inside = false;
  const dx = radius / 74000;
  const dy = radius / 111000;
  for (const ring of rings) {
    if (!Array.isArray(ring) || ring.length < 3) return 'unknown';
    let prev = ring[ring.length - 1];
    if (!Array.isArray(prev)) return 'unknown';
    for (const vertex of ring) {
      if (!Array.isArray(vertex) || !Number.isFinite(vertex[0]) || !Number.isFinite(vertex[1])) {
        return 'unknown';
      }
      const ax = prev[0], ay = prev[1], bx = vertex[0], by = vertex[1];
      if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) {
        inside = !inside;
      }
      // Only calculate distance for segments within the location's error box.
      if (x + dx >= Math.min(ax, bx) && x - dx <= Math.max(ax, bx) &&
          y + dy >= Math.min(ay, by) && y - dy <= Math.max(ay, by)) {
        const u = (bx - ax) * 74000, v = (by - ay) * 111000;
        const a = (x - ax) * 74000, b = (y - ay) * 111000;
        const t = Math.max(0, Math.min(1, (a * u + b * v) / (u * u + v * v || 1)));
        if ((a - t*u) ** 2 + (b - t*v) ** 2 <= radius ** 2 + 1e-12) return 'edge';
      }
      prev = vertex;
    }
  }
  return inside ? 'inside' : 'outside';
}

export function coverage(point, area, accuracy = 0) {
  // Allow for rounding and the city's simplified boundary lines.
  const radius = accuracy + 6;
  const service = locate(point, area.service, radius);
  if (service !== 'inside') return service;
  if (!area.networks?.length) return 'unknown';
  for (const network of area.networks) {
    const location = locate(point, network, radius);
    if (location === 'inside') return 'network';
    if (location !== 'outside') return location;
  }
  return 'covered';
}

export function checkEvents(point, events, accuracy = 0) {
  if (!validPoint(point) || !Array.isArray(events)) return { status: 'unknown' };
  let status = 'clear';
  const now = Date.now();
  for (const event of events) {
    if (Number(event?.startTime) > now) continue;
    const polygons = event?.polygons;
    const location = validBoundary(polygons) ? locate(point, polygons.rings, accuracy) : 'unknown';
    if (location === 'inside' || (location === 'edge' && !accuracy)) {
      return { status: 'outage', event };
    }
    if (location === 'unknown' || location === 'edge') status = location;
  }
  return { status };
}

// The live feed determines membership. Only reuse the geometry of the same
// report version, never a saved list of active outages.
export function boundaryKey(event) {
  if (!Number.isSafeInteger(event?.id) || !Number.isSafeInteger(event.lastUpdatedTime) ||
      event.lastUpdatedTime <= 0) return null;
  return [event.id, event.lastUpdatedTime, event.startTime, event.longitude,
    event.latitude, event.numPeople].join(':');
}

export function withBoundaries(events, index) {
  if (!Array.isArray(events) || !index) return events;
  return events.map(event => {
    if (event?.polygons) return event;
    const key = boundaryKey(event);
    const rings = key && index[key];
    return validBoundary({ rings }) ? { ...event, polygons: { rings } } : event;
  });
}

// Check supplied boundaries first, then resolve every missing active area.
// Limit concurrent requests, never the number of reports in a negative result.
export async function checkReports(point, events, accuracy, loadPolygon, cancelled = () => false) {
  const match = checkEvents(point, events, accuracy);
  if (!Array.isArray(events) || match.status === 'outage' || match.status === 'clear') return match;
  const now = Date.now();
  const missing = events.filter(event => !event?.polygons && Number.isSafeInteger(event?.id) &&
    !(Number(event.startTime) > now));
  if (!missing.length) return match;

  const resolved = new Map();
  let outage, confirm;
  const confirmed = new Promise(resolve => { confirm = resolve; });
  let next = 0;
  async function worker() {
    while (next < missing.length && !outage && !cancelled()) {
      const event = missing[next++];
      let polygons;
      try {
        polygons = await loadPolygon(event.id, event);
      } catch {
        continue; // An unresolved report blocks a clear result, but another one may match.
      }
      if (!polygons) continue;
      const full = { ...event, polygons };
      resolved.set(event, full);
      const result = checkEvents(point, [full], accuracy);
      if (result.status === 'outage' && !outage) {
        outage = result;
        confirm();
      }
    }
  }
  // Keep small feeds light. On busy feeds use the full eight slots even
  // when the index is only a handful of versions behind.
  const limit = events.length >= 16 ? 8 : 4;
  const workers = Array.from({ length: Math.min(limit, missing.length) }, worker);
  await Promise.race([confirmed, Promise.all(workers)]);
  if (outage) return outage;
  return checkEvents(point, events.map(event => resolved.get(event) ?? event), accuracy);
}
