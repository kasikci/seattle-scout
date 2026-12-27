import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { areas } from './areas.mjs';
import { eastShard } from '../docs/lookup.mjs';

// Public parcel addresses only. The assessor's owner and mailing fields aren't requested.
export const eastCities = [
  'Bellevue','Kirkland','Redmond','Issaquah','Sammamish','Mercer Island','Renton',
  'Beaux Arts','Clyde Hill','Hunts Point','Medina','Yarrow Point','Newcastle',
  'Woodinville','Kenmore','Bothell','Snoqualmie','North Bend','Duvall','Carnation',
];
export const countyPostalCities=['Redmond','Renton'];
const cityNames=new Map(eastCities.map(city=>[city.toUpperCase(),city]));
const countyNames=new Map(countyPostalCities.map(city=>[city.toUpperCase(),city+' (unincorporated)']));

export function parcelRow({ADDR_FULL,CTYNAME,POSTALCTYNAME,ZIP5,LAT,LON}) {
  const postal=POSTALCTYNAME?.trim()||'';
  // Only a null jurisdiction can fall back to the mailing city. Keep its
  // postal name as a searchable alias while labeling the county explicitly.
  const city=CTYNAME===null?countyNames.get(postal.toUpperCase()):cityNames.get(CTYNAME?.trim().toUpperCase());
  const street=ADDR_FULL?.trim().replace(/\s+/g,' ').toUpperCase();
  if (!city || !street || !/^[1-9]\d{0,5}[A-Z]?\s+\S/.test(street) ||
      !(LAT>47.39 && LAT<47.85 && LON>-122.32 && LON< -121.65)) return null;
  return [street,city,postal.toUpperCase()===city.toUpperCase()?'':postal,
    ZIP5||'',Math.round((LAT-47)*1e6),Math.round((-122-LON)*1e6)];
}

// For each kilometer cell, discard facilities farther from its center than
// the closest one plus the full diagonal. They cannot win anywhere in it.
export function nearest(features, describe) {
  const points=features.map(({attributes,geometry,centroid})=>{
    const {x,y}=centroid||geometry||{};
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Missing facility coordinates');
    return {x:x*75000,y:y*111000,summary:describe(attributes)};
  });
  const cells=new Map();
  return (lon,lat)=>{
    const x=lon*75000, y=lat*111000;
    const cx=Math.floor(x/1000)*1000+500, cy=Math.floor(y/1000)*1000+500;
    const key=cx+','+cy;
    if (!cells.has(key)) {
      let best=Infinity;
      const d2=p=>(p.x-cx)**2+(p.y-cy)**2;
      for (const p of points) best=Math.min(best,d2(p));
      const limit=(Math.sqrt(best)+1415)**2;
      cells.set(key,points.filter(p=>d2(p)<=limit));
    }
    let closest, best=Infinity;
    for (const p of cells.get(key)) {
      const d=(p.x-x)**2+(p.y-y)**2;
      if (d<best) { best=d; closest=p; }
    }
    return closest?[Math.round(Math.sqrt(best)),...closest.summary]:null;
  };
}

export function buildEastside() {
  const read=id=>JSON.parse(readFileSync('.cache/eastside/'+id+'.json','utf8'));
  const built=read('built');
  const zones=[
    areas(read('bins'),a=>a.Hauler),
    areas(read('power'),a=>a.NAME),
    areas(read('water'),a=>a.NAME),
    areas(read('sewer'),a=>a.NAME),
    areas(read('school'),a=>a.NAME),
    areas(read('council'),a=>a.KCCDST),
  ];
  const places=[
    nearest(read('parks'),a=>[a.SITENAME.replace('Muncipal','Municipal'),a.MANAGER]),
    nearest(read('transit'),a=>[a.STOP_ID,a.ON_STREET_NAME,a.HASTUS_CROSS_STREET_NAME,a.BEARING_CODE]),
    nearest(read('waste'),a=>[a.SITENAME,a.SITEADDR,a.CITY]),
  ];
  const rows=new Set();
  const cities=new Set();
  for (const {attributes} of read('parcels')) {
    const row=parcelRow(attributes);
    if (!row) continue;
    cities.add(row[1]);
    rows.add(row.join('\t'));
  }
  if (rows.size<100000 || ![...eastCities,...countyNames.values()].every(name=>cities.has(name))) {
    throw Error('Incomplete Eastside addresses');
  }
  const files=new Map();
  for (const row of rows) {
    const cols=row.split('\t');
    const x=-122-Number(cols[5])/1e6, y=47+Number(cols[4])/1e6;
    const values=zones.map(find=>find(x,y));
    for (const find of places) values.push(find(x,y));
    const key=eastShard(parseInt(row,10));
    if (!files.has(key)) files.set(key,[]);
    files.get(key).push(row+'\t'+JSON.stringify(values));
  }
  // Release the timestamp and results together. A CDN cannot mix two versions.
  const dir='docs/data/eastside';
  mkdirSync(dir,{recursive:true});
  for (const [key,lines] of files) {
    writeFileSync(dir+'/'+key+'.txt',built+'\n'+lines.sort().join('\n')+'\n');
  }
  console.log('Eastside:',rows.size,'address points in',eastCities.length,'cities plus county areas and',files.size,'files');
}

if (process.argv[1]===fileURLToPath(import.meta.url)) buildEastside();
