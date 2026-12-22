import { distance, pathDistance } from './geo.mjs';

export const zone = 'America/Los_Angeles';
const iso = new Intl.DateTimeFormat('sv-SE',{timeZone:zone});
export const localDate = ms => iso.format(ms);
export const day = 86400000;
export const unknown = (note='Check the city source for the latest information.',value='Unable to verify') =>
  ({state:'unknown',value,title:value,rows:[],note});
const result = (value,title,rows,note) => ({state:'ready',value,title,rows,note});
const shortDate = new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'});
const short = ms => shortDate.format(ms);

// Work in whole Seattle calendar days, including across daylight saving changes.
function holiday(ms) {
  const d = new Date(ms);
  const m = d.getUTCMonth()+1, n = d.getUTCDate();
  return (m===1 && n===1) || (m===12 && n===25) ||
    (m===11 && d.getUTCDay()===4 && n>=22 && n<=28);
}

export function bins(facts,now=Date.now()) {
  if (!facts || !/^[1-5]{3}[AB]/.test(facts) || new Set(facts.slice(0,3)).size!==1)
    return unknown('Overlapping, missing or different residential routes. Confirm with Seattle Public Utilities.','Check SPU calendar');
  const today = Date.parse(localDate(now));
  const monday = today - ((new Date(today).getUTCDay()+6)%7)*day;
  const dates = [];
  for (let week=monday;dates.length<3;week+=7*day) {
    const regular = week+(Number(facts[0])-1)*day;
    let pickup=regular;
    for (let d=week;d<=regular;d+=day) if (holiday(d)) pickup=regular+day;
    if (pickup<today) continue;
    // Week A includes Dec 22, 2026 on the SPU calendar.
    const cycle = ((week-Date.UTC(2026,11,21))/(7*day))%2===0?'A':'B';
    dates.push({pickup,recycle:cycle===facts[3]});
  }
  const {pickup,recycle}=dates[0];
  const when= pickup===today?'today':pickup===today+day?'tomorrow':short(pickup);
  return result((recycle?'3 bins':'2 bins')+' · '+when+' (est.)',
    (recycle?'All three bins':'Garbage and compost')+' · '+when,
    [['Garbage',short(pickup)],['Compost',short(pickup)],['Recycling',short(dates.find(d=>d.recycle).pickup)]],
    'Estimated single-family schedule. Apartments, businesses, route changes and storm delays may differ. Confirm with SPU.');
}

export function council(facts,meta) {
  const district = facts?.[4];
  const member = meta.members?.[district];
  if (!member?.[0]) return unknown('The location is outside Seattle or near a district boundary.','Check district map');
  const [name,email,phone] = member;
  return result('District '+district+' · '+name, 'District '+district,
    [['Councilmember',name],['Office phone',phone],['Email',email]],
    'Two citywide councilmembers also represent every district.');
}

const miles = meters => meters<161?'Under 0.1 mi':(meters/1609.344).toFixed(1)+' mi';
function closest(point,rows,radius=Infinity,metric=distance) {
  return rows.map(row=>({row,d:metric(point,row[0])})).filter(item=>item.d<=radius).sort((a,b)=>a.d-b.d);
}

export function bathrooms(point,meta) {
  const list=closest(point,meta.restrooms.filter(row=>row[3]==='OPEN'));
  if (!list.length) return unknown('No public park restrooms listed open in this snapshot.');
  const {row:[,park,description,,hours,season,,last],d}=list[0];
  const rows=[['Distance',miles(d)],['Listed hours',hours||'Check park signs'],['Season',season||'Unknown']];
  if(last) rows.push(['Last park record',localDate(last)]);
  const next = list.find(item=>item.row[1]!==park);
  if (next) rows.push(['Alternative',next.row[1]+' · '+miles(next.d)]);
  return result(miles(d).replace(' mi',' mi')+' · '+park.replace(/ Park$/,''),park,rows,(description||park)+'. Listed open in the parks inventory. Hours, locks and maintenance may vary. Distance is straight-line.');
}

const clock = minutes => (Math.floor(minutes/60)%12||12)+(minutes%60?':'+String(minutes%60).padStart(2,'0'):'')+(minutes<720?' am':' pm');
function parking(point,rows,now) {
  const hits=closest(point,rows,100,pathDistance);
  if (!hits.length) return unknown('No mapped block face within 100 meters. Check curb signs.','Check curb signs');
  const {row:[,street,side,category,limit,rpz,rates,override],d}=hits[0];
  const weekday = new Date(localDate(now)).getUTCDay();
  const schedule = rates[weekday===0?2:weekday===6?1:0] || [];
  const details=[['Nearest mapped curb',street+' · '+side+' side'],['Distance',Math.round(d)+' m'],['Category',category]];
  if (limit>0) details.push(['Time limit',limit+' min']);
  if (rpz) details.push(['Permit zone',rpz]);
  if (override!=='Y') for (const [from,to,price] of schedule)
    details.push([clock(from)+' – '+clock(to+1),'$'+price.toFixed(2)+'/hr']);
  const other=hits.find(item=>item.row[1]===street && item.row[2]!==side);
  if (other) details.push(['Opposite side',other.row[3]]);
  const value=override==='Y'?'Check posted signs':category.replace(/ Parking( Zone)?$/,'')+' · '+side+' side';
  return result(value,'Parking near this address',details,
    'Nearest mapped block face, standard schedule for this weekday. Other spaces may have different rules. Check signs for holidays, temporary restrictions and peak hours.');
}

export function nearby(point,tile,meta,now=Date.now()) {
  if (!tile?.built || tile.built!==meta.times.built) throw Error('Mismatched neighborhood snapshot');
  const age = now-tile.built;
  const stale = unknown('The local data is out of date. Open the official map for updates.','Refresh needed');
  const nearbyHoles=closest(point,tile.potholes,402.336);
  const open=nearbyHoles.filter(item=>item.row[2]!=='COMPLETED');
  const fixed=nearbyHoles.filter(item=>item.row[2]==='COMPLETED');
  const holes=open.length?open.length+' open report'+(open.length===1?'':'s'):'No open reports';
  const potholes=result(holes,holes+' within ¼ mile',
    [...open,...fixed].slice(0,6).map(({row:[,address,status,when],d})=>[address||miles(d),
      (status==='COMPLETED'?'Repaired':'Reported')+(when?' · '+new Date(when).toISOString().slice(0,10):'')]),
    'Includes pending work and repairs from the last 90 days. Report locations are approximate and the city updates overnight.');
  const records = closest(point,tile.permits,402.336);
  const count=records.length+' permit'+(records.length===1?'':'s');
  const permits=result(count+' nearby',count+' within ¼ mile',
    records.slice(0,8).map(({row:[,address,number,type,status,date]})=>
      [(address||'Site')+' · '+number, [type,status,date].filter(Boolean).join(' · ')]),
    'Nearest mapped building and land use applications since '+meta.times.since+'. Excludes canceled, denied, expired and withdrawn records. A permit does not establish that work has begun.');
  return {
    parking:age>7*day?stale:parking(point,tile.parking,now),
    potholes:age>3*day || !meta.times.potholes || now-meta.times.potholes>4*day?stale:potholes,
    permits:age>3*day?stale:permits,
  };
}
