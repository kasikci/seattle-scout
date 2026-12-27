// Download only the fields used for street lookup. No API credentials required.
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { normalize } from '../docs/lookup.mjs';

const county = 'https://services.arcgis.com/Ej0PsM5Aw677QF1W/arcgis/rest/services/ADDRESS_POINT_642';
const city = 'https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/';
const where = 'LAT BETWEEN 47.441 AND 47.781 AND LON BETWEEN -122.447 AND -122.209';

async function query(service, parameters) {
  const url = service + '/FeatureServer/0/query?' + new URLSearchParams({ f: 'json', ...parameters });
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw Error('HTTP ' + response.status);
      const data = await response.json();
      if (data.error) throw Error(JSON.stringify(data.error));
      return data;
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, attempt * 2000));
    }
  }
}

async function boundaries(layer) {
  const data = await query(city + layer, {
    where: '1=1', outSR: 4326, maxAllowableOffset: 0.00004, geometryPrecision: 5,
  });
  const polygons = data.features.map(f => f.geometry.rings);
  if (!polygons.length || polygons.some(p => !p[0]?.length)) throw Error('Missing ' + layer);
  return polygons;
}

async function readPoints(service, params, add) {
  const { count } = await query(service, { where: params.where, returnCountOnly: true });
  if (!(count > 200000)) throw Error('Unexpected public dataset size');
  const pageSize = 16000;
  for (let offset = 0; offset < count; offset += pageSize) {
    const { features } = await query(service, {
      ...params, resultType: 'standard', orderByFields: 'OBJECTID',
      resultOffset: offset, resultRecordCount: pageSize,
    });
    if (features.length !== Math.min(pageSize, count - offset)) throw Error('Incomplete address download');
    for (const feature of features) add(feature);
    console.log('Read', offset + features.length, 'of', count, 'address points');
  }
}

async function download() {
  const [service, networks] = await Promise.all([
    boundaries('SCL_Service_Area'), boundaries('Network_Boundaries'),
  ]);
  if (service.length !== 1 || networks.length < 3) throw Error('Unexpected boundary count');
  const rows = [];
  const streets = new Set();
  await readPoints(county, {
    where, returnGeometry: false, outFields: 'ADDR_FULL,CTYNAME,POSTALCTYNAME,ZIP5,LAT,LON',
  }, ({ attributes: a }) => {
    rows.push([a.ADDR_FULL, a.CTYNAME, a.POSTALCTYNAME, a.ZIP5, a.LAT, a.LON].join('\t'));
    if ((a.CTYNAME || a.POSTALCTYNAME)?.toUpperCase() === 'SEATTLE') streets.add(normalize(a.ADDR_FULL));
  });

  // Supplement the county index with Seattle's Master Address File. Exclude
  // canceled/retired records and require utility billing evidence for drafts.
  const countyCount = rows.length;
  await readPoints(city + 'TRANSPO_MAFDAP_PV', {
    where: "CITY='SEATTLE' AND (DCLUSTAT IN ('FIELD VERIFIED', 'INITIAL VALUE') OR (DCLUSTAT = 'DRAFT' AND MAILUSECODE = 1))",
    outFields: 'MAF_ADDRESS,ZIP', outSR: 4326, geometryPrecision: 6,
  }, ({ attributes: a, geometry }) => {
    const street = a.MAF_ADDRESS?.trim().replace(/\s+/g, ' ');
    if (!street || !geometry) return;
    const key = normalize(street);
    if (streets.has(key)) return;
    rows.push([street, 'Seattle', '', a.ZIP, geometry.y, geometry.x].join('\t'));
    streets.add(key);
  });
  console.log('Added', rows.length - countyCount, 'Seattle addresses');
  await writeFile('docs/boundaries.json', JSON.stringify({ service: service[0], networks }));
  await writeFile('.cache/points.tsv', rows.join('\n'));
}

await mkdir('.cache', { recursive: true });
if (!process.argv.includes('--cached')) {
  await Promise.all([download(),import('./download.mjs')]);
  const { refresh }=await import('./outage-index.mjs');
  await refresh();
  await import('./eastside-download.mjs');
}
execFileSync('rustc', ['-O', 'scripts/index.rs', '-o', '.cache/index'], { stdio: 'inherit' });
execFileSync('.cache/index', [], { stdio: 'inherit' });
await import('./services.mjs');
const {buildEastside}=await import('./eastside.mjs');
buildEastside();
await import('./pack.mjs');
