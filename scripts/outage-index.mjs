import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { waterFeed } from '../docs/sources.mjs';
import { snowFeed } from '../docs/live.mjs';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { boundaryKey, feed, validBoundary } from '../docs/outages.mjs';

// Keep full-precision rings for versioned pins. Missing entries are resolved
// against City Light directly when someone checks an address.
export async function makeIndex(events, previous, load) {
  const index = {};
  const pending = new Map();
  for (const event of events) {
    const key = boundaryKey(event);
    if (!key) continue;
    // Keep full-feed shapes for a sudden switch to pins during a storm.
    if (event.polygons) {
      if (validBoundary(event.polygons)) index[key] = event.polygons.rings;
      continue;
    }
    if (validBoundary({ rings: previous?.[key] })) index[key] = previous[key];
    else pending.set(key, event.id);
  }
  const entries = pending.entries();
  async function worker() {
    for (const [key, id] of entries) {
      const polygons = await load(id);
      if (validBoundary(polygons)) index[key] = polygons.rings;
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, pending.size) }, worker));
  return Object.fromEntries(Object.keys(index).sort().map(key => [key, index[key]]));
}

// Retry transient misses once, retaining every version already verified.
export async function refreshIndex(events,previous,load) {
  let index=await makeIndex(events,previous,load);
  const missing=()=>events.filter(e=>boundaryKey(e) && !index[boundaryKey(e)] && !(e.startTime>Date.now())).length;
  if (missing()) index=await makeIndex(events,index,load);
  if (missing()>8) throw Error('Incomplete outage index exceeds the browser request limit');
  return index;
}

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response.json();
}

// Public, citywide data only. Geometry stays in the versioned index.
export function snapshot(at,events,water,layers,index={}) {
  const complete = data => Array.isArray(data?.features) && !data.error && !data.exceededTransferLimit;
  const power = events.every(boundaryKey) ? events.map(event=>{
    const {id,startTime,lastUpdatedTime,longitude,latitude,numPeople,cause,etrTime}=event;
    const rings=index[boundaryKey(event)];
    let box;
    if (validBoundary({rings})) {
      let west=180,south=90,east=-180,north=-90;
      for(const ring of rings) for(const [x,y] of ring) {
        west=Math.min(west,x); east=Math.max(east,x);
        south=Math.min(south,y); north=Math.max(north,y);
      }
      box=[Math.floor(west*1000),Math.floor(south*1000),Math.ceil(east*1000),Math.ceil(north*1000)];
    }
    return {id,startTime,lastUpdatedTime,longitude,latitude,numPeople,cause,etrTime,box};
  }) : null;
  const outages = complete(water) ? {features:water.features.map(({attributes,geometry})=>{
    const {OUTAGE_STATUS,REASON,ESTIMATED_END_DATE,ESTIMATED_START_DATE}=attributes||{};
    return {geometry,attributes:{OUTAGE_STATUS,REASON,ESTIMATED_END_DATE,ESTIMATED_START_DATE}};
  })} : null;
  const snow = layers.length===3 && layers.every(complete) ? layers.map(({features})=>({features})) : null;
  return {at,power,water:outages,snow};
}

async function writeAtomic(file,value) {
  await writeFile(file+'.tmp',JSON.stringify(value));
  await rename(file+'.tmp',file);
}

export async function refresh(file = 'docs/outage-index.json') {
  const at=Date.now();
  const optional=url=>get(url).catch(()=>null);
  const [events,water,tracks]=await Promise.all([
    get(feed),optional(waterFeed),Promise.all(snowFeed(optional)),
  ]);
  if (!Array.isArray(events)) throw Error('Invalid outage feed');
  const previous = await readFile(file, 'utf8').then(JSON.parse).catch(() => ({}));
  const index = await refreshIndex(events, previous, async id => {
    await wait(150);
    return get(feed + '/' + id + '/polygons').catch(() => null);
  });
  console.log('Indexed', Object.keys(index).length, 'of', events.length, 'reports');
  const dir=join(dirname(file),'data');
  await mkdir(dir,{recursive:true});
  await writeAtomic(file,index);
  await writeAtomic(join(dir,'reports.json'),snapshot(at,events,water,tracks,index));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await refresh();
