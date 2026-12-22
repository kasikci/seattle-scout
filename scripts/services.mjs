import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { coverage } from '../docs/outages.mjs';
import { areas } from './areas.mjs';
import { cell, tile } from '../docs/geo.mjs';

const read = id => JSON.parse(readFileSync('.cache/layers/'+id+'.json','utf8'));
const times = read('times');
const weekdays = ['MON','TUE','WED','THU','FRI'];
const day = a => weekdays.indexOf(a.PCKUP_DAY)+1 || '?';
const neighborhoods = read('neighborhoods');
const members = Object.fromEntries(read('members').map(({attributes:a}) =>
  [a.C_DISTRICT,[a.Name,a.Email,a.Phone]]));
if (Object.keys(members).length !== 7 || neighborhoods.length<40) throw Error('Incomplete districts');
const lookups = [
  areas(read('garbage'),day),
  areas(read('compost'),day),
  areas(read('recycling'),a => String(day(a))+(['A','B'].includes(a.FREQUENCY)?a.FREQUENCY:'?')),
  areas(read('council'),a=>a.C_DISTRICT),
  areas(read('water'),()=>1),
  areas(neighborhoods,(_,index)=>index,0),
];
const serviceArea=JSON.parse(readFileSync('docs/boundaries.json','utf8'));
const tiles = new Map();
mkdirSync('docs/data',{recursive:true});
for (const name of readdirSync('docs/addresses')) {
  const file='docs/addresses/'+name;
  const rows=readFileSync(file,'utf8').trimEnd().split('\n').map(row=>{
    const cols=row.split('\t').slice(0,6);
    const x=(-122000000-Number(cols[5]))/1e6, y=(47000000+Number(cols[4]))/1e6;
    if (!tiles.has(tile([x,y]))) tiles.set(tile([x,y]), {parking:[],potholes:[],permits:[]});
    const [trash,yard,recycle,district,water,area]=lookups.map(find=>find(x,y));
    // Keep these facts in the address row so a new release cannot desync parallel indexes.
    cols.push(trash+yard+recycle.padEnd(2,'?')+district+water+area);
    if (cols[1].toUpperCase()==='SEATTLE' && coverage([x,y],serviceArea)==='covered') cols.push('1');
    return cols.join('\t');
  });
  writeFileSync(file,rows.join('\n')+'\n');
}

// Duplicate nearby records across tile edges. A search needs one area file.
function add(type,points,row,pad) {
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  if (!points.length || !xs.concat(ys).every(Number.isFinite)) throw Error('Invalid '+type);
  const [a,b]=cell([Math.min(...xs)-pad/75000,Math.min(...ys)-pad/111000]);
  const [c,d]=cell([Math.max(...xs)+pad/75000,Math.max(...ys)+pad/111000]);
  for(let i=a;i<=c;i++) for(let j=b;j<=d;j++) tiles.get(i+'-'+j)?.[type].push(row);
}
const point = g => [g.x,g.y];
for (const {attributes:a,geometry:g} of read('potholes')) {
  if (!g) throw Error('Missing pothole location');
  const p=point(g);
  add('potholes',[p],[p,a.LOCATION?.trim().split(',')[0],a.WO_STATUS,a.COMPDT||a.INITDT,a.TOTALRPRD],405);
}
for (const a of read('permits')) {
  const p=[Number(a.longitude),Number(a.latitude)];
  add('permits',[p],[p,a.originaladdress1,a.permitnum,a.permittypedesc,a.statuscurrent,a.applieddate.slice(0,10)],405);
}
for (const {attributes:a,geometry:g} of read('parking')) {
  if (!g?.paths?.length || !a.UNITDESC || !a.PARKING_CATEGORY || a.PARKING_CATEGORY==='None') continue;
  const hours = [];
  if (a.PAID_SPACES>0 || a.PARKING_CATEGORY==='Paid Parking') {
    for (const prefix of ['WKD','SAT','SUN']) {
      const rates=[];
      for(let n=1;n<=3;n++) {
        const start=a[prefix+'_START'+n], end=a[prefix+'_END'+n], rate=a[prefix+'_RATE'+n];
        if (end>start && Number.isFinite(rate)) rates.push([start,end,rate]);
      }
      hours.push(rates);
    }
  }
  add('parking',g.paths.flat(),[g.paths,a.UNITDESC,a.SIDE,a.PARKING_CATEGORY,a.PARKING_TIME_LIMIT,a.RPZ_ZONE,hours,a.OVERRIDEYN],110);
}
const restrooms=read('restrooms').filter(f=>f.geometry && f.attributes.PARK).map(({attributes:a,geometry:g})=>
  [point(g),a.PARK,a.DESCRIPTION,a.CURRENTSTATUS,a.HOURS,a.SEASON,a.RSNCLOSED,a.LAST_RECORD_DATE]);
const meta={times,members,neighborhoods:neighborhoods.map(f=>f.attributes.AREA_NAME),restrooms};
writeFileSync('docs/data/city.json',JSON.stringify(meta));
for (const [id,items] of tiles) writeFileSync('docs/data/'+id+'.json',JSON.stringify({built:times.built,...items}));
console.log('Indexed',tiles.size,'area files and',restrooms.length,'public park restrooms');
