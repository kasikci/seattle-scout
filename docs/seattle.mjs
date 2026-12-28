import { placeShard } from './lookup.mjs?v=2';
import { bathrooms, bins, council, day, localDate, nearby, unknown, zone } from './services.mjs';
import { areaCatalog, power, powerFeed, recentReports, snow, snowFeed, snowLayers, stamp, water } from './live.mjs';
import { tile } from './geo.mjs';
import { sources, waterFeed } from './sources.mjs';

export const catalog = {
  bins:['Bin collection','Which bins go out?','Seattle Public Utilities'],
  power:['Power outages','Is the power out?','Seattle City Light'],
  water:['Water outages','Any shutoffs planned?','Seattle Public Utilities'],
  snow:['Snow removal','Recent plow tracks','SDOT'],
  parking:['Street parking','Rates and time limits','SDOT'],
  potholes:['Potholes','Reports and repairs','SDOT'],
  permits:['Construction','Nearby permits','Shaping Seattle'],
  restrooms:['Public restrooms','Nearest park facilities','Seattle Parks'],
  council:['City Council','Who represents me?','Seattle City Council'],
};

export const savedKey='seattle-lookup:places';
export const example='400 Broad St';
export const noMatch='No match. Check the street and city. Some buildings share a parcel address.';
export const addressFile=number=>'./places/'+placeShard(number);
export const locationLabel=item=>[item.area||'Seattle','Seattle, WA '+item.zip];

export function serviceLinks(chosen,answer,panel,link) {
  panel.append(link('Open '+catalog[chosen][2]+' ↗',sources[chosen]));
  if (chosen==='bins') panel.append(' · ',link('Service alerts ↗','https://atyourservice.seattle.gov/'));
  if (chosen==='potholes') panel.append(' · ',link('Report a pothole ↗','https://www.seattle.gov/customer-service-bureau/find-it-fix-it-mobile-app'));
}

export function instructions(popup,node) {
  popup.append(node('p','Enter a street address and city. Seattle results include live reports. Eastside results show mapped providers and facilities. For unincorporated areas, enter the mailing city. Check the utility link for live outages.'),
    node('p','Street matching runs locally using Seattle and King County data. The host sees shared address files and area tiles. An exact match can load a shared area tile before selection. Heavy snow activity can trigger a request to SDOT for an approximate area.'),
    node('p','GoatCounter estimates visits without cookies. It keeps your IP address and browser information in memory for up to 8 hours. We send no searches, results or referrer. We skip counting when Private mode, Global Privacy Control or Do Not Track is on at page load.'),
    node('p','Independent estimates only. City reports can lag. Public data from Seattle, Washington State and King County GIS. Data provided by permission of King County. Do not resell King County data.'));
}

export function createServices(request,update,showHeading,getRevision) {
  // Overlap citywide requests with typing. Consume them once, so an explicit
  // second Check always fetches fresh reports. No address goes to a geocoder.
  let pending;
  function prepare() {
    if (!pending || Date.now()-pending.at>30000) {
      // Pages can cache a file for ten minutes. Read both parts from the same
      // minute, then validate timestamp and event versions before using them.
      const at=Date.now();
      const version='?v='+Math.floor(at/60000);
      const snapshot=request('./data/reports.json'+version);
      const index=snapshot.then(data=>areaCatalog(data,part=>
        request((part==null?'./outage-index.json':'./power/'+part+'.json')+version)));
      pending={at,index,snapshot,
        power:powerFeed(request,index).catch(()=>null),
        water:request(waterFeed),snow:snowFeed(request),
        meta:request('./data/city.json')};
    }
    return pending;
  }
  // Overlap the shared tile and any missing City Light boundaries with
  // confirmation. Keep the results private until the matching item is selected.
  function prepareMatch(batch,item) {
    if (batch.match?.item.label!==item.label) {
      const match={item,version:getRevision()};
      batch.match=match;
      match.local=request('./data/'+tile(item.point)+'.json',false,'high');
      const cancelled=()=>batch.match!==match || (pending!==batch && match.version!==getRevision());
      match.area=item.covered?null:(batch.area??=request('./boundaries.json'));
      match.power=Promise.all([match.area,batch.power])
        .then(([area,events])=>power(item,area,events,request,cancelled,undefined,batch.index))
        .catch(()=>unknown());
    }
    batch.match.version=getRevision();
    return batch.match;
  }
  function run(item,save,current) {
    const point=item.point;
    const batch=prepare();
    pending=null;
    const meta=batch.meta;
    const match=prepareMatch(batch,item);
    const started=Date.now();
    function task(ids,promise,apply) {
      promise.then(data=>{
        if (current()) apply(data);
      }).catch(()=>{
        if (current()) for (const id of ids) update(id,unknown());
      });
    }
    task(['bins','council','restrooms'],meta,data=>{
      const {times}=data;
      if (!times.built || started-times.built>7*day) throw Error('Old build');
      item.area=data.neighborhoods[item.facts?.slice(6)];
      showHeading();
      const snapshot='Snapshot '+stamp(times.built);
      update('bins',bins(item.facts,started),snapshot+' · Route layer '+localDate(times.recycling));
      update('council',council(item.facts,data),snapshot);
      update('restrooms',bathrooms(point,data),'Park inventory updated '+localDate(times.restrooms));
    });
    task(['parking','potholes','permits'],Promise.all([match.local,meta]),([file,data])=>{
      for (const [id,answer] of Object.entries(nearby(point,file,data))) {
        update(id,answer,'Snapshot '+stamp(file.built));
      }
    });
    const checked='Checked '+stamp(batch.at);
    task(['power'],match.power,answer=>update('power',answer,checked));
    task(['water'],batch.water,data=>update('water',water(item,data),checked));
    task(['snow'],snowLayers(point,batch.snow,request),data=>update('snow',snow(point,data),checked));
    if (save) {
      const waiting=id=>answers.get(id).state==='loading';
      Promise.all([match.area,batch.snapshot,batch.index]).then(async ([area,data,index])=>{
        if (!current()) return;
        const initial=await recentReports(item,area,data,index,Date.now(),waiting);
        if (!current()) return;
        for (const [id,answer] of Object.entries(initial)) {
          if (waiting(id)) {
            update(id,answer,'Snapshot '+stamp(data.at)+' · Checking live reports…',data.at);
          }
        }
      }).catch(()=>{}); // The direct checks below always finish independently.
    }
  }

  return {prepare,run,preview(item) {
    if (item) prepareMatch(prepare(),item);
    else if (pending) pending.match=null;
  }};
}
