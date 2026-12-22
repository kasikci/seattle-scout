import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { arc } from '../docs/sources.mjs';

const now = Date.now();
const since = days => new Date(now - days * 86400000).toISOString().slice(0, 10);
const times = { built: now, since: since(365) };
const rates = ['WKD','SAT','SUN'].flatMap(day => [1,2,3].flatMap(n =>
  ['START','END','RATE'].map(field => day + '_' + field + n))).join(',');
const layers = {
  garbage: ['Residential_Garbage_Routes', 0, 'PCKUP_DAY'],
  recycling: ['Residential_Recycle_Routes', 0, 'PCKUP_DAY,FREQUENCY'],
  compost: ['Residential_Food_and_Yard_Waste_Routes', 3, 'PCKUP_DAY'],
  council: ['Seattle_City_Council_Districts', 0, 'C_DISTRICT'],
  members: ['Council_District_Member_Info', 0, 'C_DISTRICT,Name,Email,Phone'],
  neighborhoods: ['neighborhoods', 44, 'AREA_NAME', "TYPE='CRA'"],
  water: ['SPU_Water_Service_Areas', 0, 'NAME', "SP_CST_DSC='Seattle Direct Retail'"],
  restrooms: ['Parks_Restrooms', 0, 'PARK,DESCRIPTION,SEASON,HOURS,CURRENTSTATUS,RSNCLOSED,LAST_RECORD_DATE', "OPENTOPUBLIC='YES'"],
  potholes: ['Pothole_Status', 0, 'LOCATION,WO_STATUS,RESULTDESC,INITDT,COMPDT,TOTALRPRD',
    "WO_STATUS <> 'COMPLETED' OR (COMPDT >= DATE '" + since(90) + "' AND TOTALRPRD > 0)"],
  parking: ['Blockface', 1, 'UNITDESC,SIDE,PARKING_CATEGORY,PAID_SPACES,RPZ_ZONE,PARKING_TIME_LIMIT,OVERRIDEYN,' + rates],
};

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw Error('HTTP ' + response.status);
      const data = await response.json();
      if (data.error) throw Error(JSON.stringify(data.error));
      return data;
    } catch (error) {
      if (attempt === 3) throw error;
      await wait(1000 * attempt);
    }
  }
}

async function download(id) {
  const [name, index, outFields, where = '1=1'] = layers[id];
  const base = arc + name + '/FeatureServer/' + index;
  const meta = await get(base + '?f=json');
  const query = args => get(base + '/query?' + new URLSearchParams({ f:'json', where, ...args }));
  const { count } = await query({ returnCountOnly:true });
  if (!Number.isInteger(count) || count === 0) throw Error('Empty layer ' + id);
  times[id] = meta.editingInfo?.dataLastEditDate || meta.editingInfo?.lastEditDate || null;
  const rows = [];
  while (rows.length < count) {
    const { features } = await query({ outFields, outSR:4326, returnGeometry:id !== 'members',
      resultOffset:rows.length, resultRecordCount:Math.min(count, 2000), orderByFields:'OBJECTID',
      ...(id==='parking' ? {geometryPrecision:6} : {}) });
    if (!features?.length) throw Error('Incomplete ' + id);
    rows.push(...features);
  }
  if (rows.length !== count) throw Error('Layer changed during build: ' + id);
  return rows;
}

async function permits(id) {
  const url = 'https://data.seattle.gov/resource/' + id + '.json?';
  const where = "applieddate >= '" + times.since + "T00:00:00.000' AND latitude IS NOT NULL AND longitude IS NOT NULL AND statuscurrent NOT IN ('Canceled','Withdrawn','Denied','Expired')";
  const rows = await get(url + new URLSearchParams({
    $select:'permitnum,originaladdress1,permittypedesc,statuscurrent,applieddate,latitude,longitude',
    $where:where, $limit:50000, $order:'permitnum',
  }));
  if (!rows.length || rows.length >= 50000) throw Error('Incomplete permit list');
  return rows;
}

await mkdir('.cache/layers',{recursive:true});
const queue = [...Object.keys(layers), 'permits'];
async function worker() {
  while (queue.length) {
    const id = queue.shift();
    try {
      const features = id === 'permits' ? [...await permits('76t5-zqzr'), ...await permits('ht3q-kdvx')] : await download(id);
      console.log(id, features.length);
      await writeFile('.cache/layers/' + id + '.json',JSON.stringify(features));
    } catch (e) {
      throw new Error('Failed to download '+id, {cause:e});
    }
  }
}
await Promise.all([worker(),worker(),worker()]);
await writeFile('.cache/layers/times.json', JSON.stringify(times));
