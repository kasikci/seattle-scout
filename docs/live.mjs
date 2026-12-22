import { boundaryKey, checkEvents, checkReports, coverage, feed, validBoundary, withBoundaries } from './outages.mjs';
import { localDate, zone, unknown } from './services.mjs';
import { pathDistance, cell } from './geo.mjs';
import { arc } from './sources.mjs';

let checkTime;
export function stamp(ms) {
  checkTime ??= new Intl.DateTimeFormat('en-US',{
    timeZone:zone, month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short',
  });
  return checkTime.format(ms);
}
function live(value,title,rows,note,tone) {
  return {state:'ready',value,title,rows,note,tone};
}
const ringsKey='seattle-lookup:rings';
const inFlight=new WeakMap();
function savedRings(storage) {
  try { return JSON.parse((storage??globalThis.sessionStorage)?.getItem(ringsKey)) || {}; }
  catch { return {}; }
}
// Bound all lookup traffic for a feed, including prefetches and edits to a
// suggestion. A new Check can finish the next batch using saved versions.
function fetchShape(get,events,id) {
  if (!inFlight.has(events)) inFlight.set(events,new Map());
  const pending=inFlight.get(events);
  if (!pending.has(id)) {
    if (pending.size>=8) return;
    pending.set(id,Promise.resolve(get(feed+'/'+id+'/polygons')).catch(()=>null));
  }
  return pending.get(id);
}

export async function power(site,area,events,get,cancelled,storage) {
  if (!area || !Array.isArray(events)) return unknown();
  const region = coverage(site.point,area,site.accuracy);
  if (region==='edge' || region==='outside') return unknown('Near or outside the mapped City Light service boundary.','Check coverage');
  if (region!=='covered' && region!=='network') return unknown();
  // Only extra public shapes are saved. The live feed determines membership
  // and a version change invalidates the corresponding shape.
  let saved, limited=false;
  const extra={};
  async function resolve(id,event) {
    const version=boundaryKey(event);
    saved ??= savedRings(storage);
    const cached={rings:version && saved[version]};
    const request=validBoundary(cached)?cached:fetchShape(get,events,id);
    if (!request) limited=true;
    const polygons=await request;
    if (version && validBoundary(polygons)) extra[version]=polygons.rings;
    return polygons;
  }
  const match=await checkReports(site.point,events,site.accuracy,resolve,cancelled);
  if (Object.keys(extra).length && !cancelled?.()) {
    try { (storage??globalThis.sessionStorage)?.setItem(ringsKey,JSON.stringify(extra)); } catch { /* Optional cache. */ }
  }
  const note='Reported areas are approximate. Only your utility can verify an individual meter.';
  if (match.status==='outage') {
    const event=match.event;
    const rows=[['Cause',event.cause||'Investigating']];
    if (Number.isFinite(event.numPeople)) rows.push(['Customers affected',String(event.numPeople)]);
    if (Number(event.etrTime)>Date.now()) rows.push(['Estimated restoration',stamp(Number(event.etrTime))]);
    return live('Outage reported','Reported outage in your area',rows,note,'alert');
  }
  if (region==='network') return unknown('The city map may omit outages in underground networks.','Limited map coverage');
  if (limited) return unknown('Several outage areas changed. Check again to continue or open City Light for the latest map.');
  if (match.status!=='clear') return unknown('At least one report could not be verified, or the location is near a boundary.');
  const total=events.filter(r=>!(Number(r.startTime)>Date.now())).length;
  return live('No outage reported','No reported power outage',[['Active areas checked',String(total)]],note,'good');
}

export async function powerFeed(get,boundaries,storage) {
  const reports=get(feed);
  const index=boundaries||get('./outage-index.json');
  const events=await reports;
  if (!Array.isArray(events) || events.every(e=>e?.polygons)) return events;
  const reportsWithShapes=withBoundaries(events,await index);
  // A few changed reports can be fetched while the address is still loading.
  // Leave larger backlogs to the bounded, cancellable check after matching.
  const now=Date.now();
  const missing=reportsWithShapes.filter(e=>!e?.polygons && boundaryKey(e) && !(Number(e.startTime)>now));
  if (missing.length && missing.length<=4) {
    const saved=savedRings(storage);
    for(const event of missing) {
      if (!validBoundary({rings:saved[boundaryKey(event)]})) {
        fetchShape(get,reportsWithShapes,event.id);
      }
    }
  }
  return reportsWithShapes;
}

const wallTime = new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit'});
// SPU returns Pacific wall times without a UTC offset. Compare in that same zone.
function scheduled(value) {
  const match=/^(\d\d)\/(\d\d)\/(20\d\d) (\d{1,2}):(\d\d) (AM|PM)$/.exec(value);
  if (!match) return null;
  const [,month,date,year,h,m,half]=match;
  const iso=year+'-'+month+'-'+date;
  if (!Number.isFinite(Date.parse(iso)) || new Date(iso).toISOString().slice(0,10)!==iso ||
      +h<1 || +h>12 || +m>59) return null;
  return iso+' '+String(+h%12+(half==='PM'?12:0)).padStart(2,'0')+':'+m;
}

export function water(site,data,now=Date.now()) {
  if (site.facts?.[5]!=='1') return unknown('Not confirmed inside the SPU direct retail water service area.','Check coverage');
  if (!Array.isArray(data?.features) || data.exceededTransferLimit) return unknown();
  const rows=[];
  let uncertain=false;
  for (const item of data.features) {
    const a=item?.attributes;
    if (['RESTORED','CANCELED'].includes(a?.OUTAGE_STATUS)) continue;
    const {status}=checkEvents(site.point,[{polygons:item?.geometry}],site.accuracy);
    if (status==='clear') continue;
    if (status!=='outage') { uncertain=true; continue; }
    const current=localDate(now)+' '+wallTime.format(now);
    const end=scheduled(a?.ESTIMATED_END_DATE);
    if (a?.OUTAGE_STATUS==='ACTIVE') return live('Outage reported','Active water outage',
      [['Reason',a.REASON||'Not listed'],['Estimated restoration',end>current?a.ESTIMATED_END_DATE:'Not confirmed']],
      'Pacific time. The reported area may include unaffected buildings.','alert');
    const start=scheduled(a?.ESTIMATED_START_DATE);
    if (a?.OUTAGE_STATUS!=='UPCOMING' || !start || start<=current || !end || end<=start) uncertain=true;
    else rows.push([a.ESTIMATED_START_DATE,a.ESTIMATED_END_DATE]);
  }
  if (uncertain) return unknown('SPU supplied an incomplete boundary or conflicting report dates. Confirm with the utility.');
  if (rows.length) return live('Planned shutoff','Scheduled water work',rows,'Start and estimated end in Pacific time.','alert');
  return live('No outage reported','No reported water outage',[['Scheduled work','None reported here']],
    'Building maintenance and unreported outages may also interrupt service.','good');
}

const windows = ['0001','0103','0312'];
function trackUrl(range,params) {
  return arc+'WinterWeather_AVL_'+range+'hr_view/FeatureServer/0/query?'+
    new URLSearchParams({where:'1=1',outFields:'DATETIMESTAMP',returnGeometry:true,outSR:4326,
      geometryPrecision:5,f:'json',...params});
}

// Empty windows need no address. During storms, retry truncated layers within
// the same padded square kilometer for all addresses in a tile.
export function snowFeed(get) {
  return windows.map(range=>get(trackUrl(range,{resultRecordCount:100})));
}
export function snowLayers(point,pending,get) {
  const [i,j]=cell(point);
  const box=[(i-.45)/75-122.5,(j-.45)/110+47.4,(i+1.45)/75-122.5,(j+1.45)/110+47.4];
  return Promise.all(pending.map(async (promise,index)=>{
    const data=await promise;
    if (!data?.exceededTransferLimit) return data;
    return get(trackUrl(windows[index],{geometry:box.map(x=>x.toFixed(5)).join(','),
      geometryType:'esriGeometryEnvelope',spatialRel:'esriSpatialRelIntersects',inSR:4326}));
  }));
}
export function snow(point,layers,now=Date.now()) {
  if (layers.length!==3) return unknown();
  let latest;
  for (const data of layers) {
    if (!Array.isArray(data?.features) || data.exceededTransferLimit) return unknown();
    for (const row of data.features) {
      const ms=row?.attributes?.DATETIMESTAMP;
      const paths=row?.geometry?.paths;
      if (!Number.isFinite(ms) || ms>now+60000 || !paths?.length) return unknown();
      const meters=pathDistance(point,paths);
      if (!Number.isFinite(meters)) return unknown();
      if (meters<=402.336 && now-ms<=43200000 && (!latest || latest.ms<ms)) latest={ms,meters};
    }
  }
  const note='SDOT vehicle tracks within ¼ mile over 12 hours. Tracking is incomplete and does not establish road conditions.';
  if (!latest) return live('No tracks in 12 hr','No recent vehicle tracks nearby',[],note);
  const minutes=Math.max(0,Math.floor((now-latest.ms)/60000));
  return live('Nearby · '+minutes+' min ago','Winter response nearby',
    [['Most recent track',stamp(latest.ms)],['Distance',Math.round(latest.meters)+' m']],note);
}

// A snapshot can answer immediately while the direct feeds are in flight.
// Reject expired, future or incomplete data, even when just one shape changed.
export async function recentReports(site,area,data,index,now=Date.now(),waiting=()=>true) {
  const answers={};
  if (!Number.isSafeInteger(data?.at) || data.at>now || now-data.at>=300000) return answers;
  if (waiting('power') && Array.isArray(data.power)) {
    const events=withBoundaries(data.power,index);
    if (events.every(e=>validBoundary(e?.polygons))) {
      const result=await power(site,area,events,async()=>null);
      if (result.state==='ready') answers.power=result;
    }
  }
  if (waiting('water')) {
    const waterResult=water(site,data.water,now);
    if (waterResult.state==='ready') answers.water=waterResult;
  }
  if (waiting('snow') && Array.isArray(data.snow)) {
    const snowResult=snow(site.point,data.snow,now);
    if (snowResult.state==='ready') answers.snow=snowResult;
  }
  return answers;
}
