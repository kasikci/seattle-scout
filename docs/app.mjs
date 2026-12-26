import { addressShard, candidates, houseNumber, matches } from './lookup.mjs?v=1';
import { bathrooms, bins, council, day, localDate, nearby, unknown, zone } from './services.mjs';
import { areaCatalog, power, powerFeed, recentReports, snow, snowFeed, snowLayers, stamp, water } from './live.mjs';
import { tile } from './geo.mjs';
import { sources, waterFeed } from './sources.mjs';

const catalog = {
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
const $ = selector => document.querySelector(selector);
const input = $('#address');
const list = $('#sl-choices');
const popup = $('#sl-fly');
const grid = $('.services');
const mark = $('.mark');
const rail = $('.rail');
const savedKey = 'seattle-lookup:places';
const privateKey = 'seattle-lookup:private';
const privacy = $('#private');
const saveNote = $('#save-note');
const normalNotice = saveNote.textContent;
try { privacy.checked=sessionStorage.getItem(privateKey)==='1'; } catch { /* Tab storage is optional. */ }
function showPrivacy() {
  $('.saved-button').hidden=privacy.checked;
  saveNote.textContent=privacy.checked?'Saving paused in this tab':normalNotice;
}
function readSaved() {
  if (privacy.checked) return [];
  try {
    const places=JSON.parse(localStorage.getItem(savedKey));
    if (Array.isArray(places)) return places.filter(s=>typeof s==='string' && s.length<=160);
  } catch { /* Storage is optional. */ }
  return [];
}
let saved=readSaved();

function node(tag,text,cls) {
  const el=document.createElement(tag);
  if (text!=null) el.textContent=text;
  if (cls) el.className=cls;
  return el;
}
function icon(name,cls='line') {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#sl-'+name);
  svg.setAttribute('class',cls);
  svg.setAttribute('aria-hidden','true');
  svg.append(use);
  return svg;
}
function link(text,url) {
  const a=node('a',text,'source');
  a.href=url;
  a.target='_blank';
  a.rel='noopener noreferrer';
  return a;
}
function message(text='') {
  $('.message').hidden=!text;
  $('.message').textContent=text;
}
function syncMark() {
  mark.hidden=!site || privacy.checked;
  const on=saved.includes(site?.label);
  mark.setAttribute('aria-pressed',String(on));
  mark.setAttribute('aria-label',on?'Remove from saved places':'Save this address in this browser profile');
}

let site, chosen, revision=0, options=[], active=-1;
const answers = new Map();
const values = new Map();
for (const [id,[name,question]] of Object.entries(catalog)) {
  const button=node('button',null,'service');
  const title=node('span');
  const value=node('span',question,'value');
  title.append(node('span',name,'name'),value);
  button.dataset.id=id;
  button.append(icon(id,'spot'),title,icon('end'));
  button.onclick=()=>{
    if (!site) {
      message('Enter your street address to check '+name.toLowerCase()+'.');
      input.focus();
    } else openService(id);
  };
  grid.append(button);
  values.set(id,value);
  const tab=node('button');
  tab.dataset.id=id;
  tab.append(icon(id,'spot'),name);
  tab.onclick=()=>openService(id,false);
  rail.append(tab);
}

const headingDate=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:zone});
function showHeading() {
  const heading=$('.neighborhood');
  heading.textContent=site?.area || (site?'Seattle':'Local services');
  if (site) heading.append(' ',node('span','Seattle, WA '+site.zip,'zip'));
  const time=$('.meta time');
  const today=localDate(Date.now());
  if (time.dateTime!==today) {
    time.dateTime=today;
    time.textContent=headingDate.format();
  }
}
function renderDetail() {
  const [name,,source]=catalog[chosen];
  const answer=answers.get(chosen);
  const top=node('div',null,'detail-top');
  const heading=node('div');
  heading.append(node('p',name+' · '+(site.area||site.zip)),node('h2',answer.title||answer.value));
  top.append(icon(chosen,'spot'),heading);
  const panel=$('.detail');
  panel.replaceChildren(top);
  if (answer.rows?.length) {
    const rows=node('div',null,'detail-list');
    for (const [label,text] of answer.rows) {
      const row=node('div',null,'detail-row');
      row.append(node('strong',label),node('span',text||'Not listed'));
      rows.append(row);
    }
    panel.append(rows);
  }
  if (answer.note) panel.append(node('p',answer.note,'note'));
  if (answer.time) panel.append(node('p',answer.time,'status-date'));
  panel.append(link('Open '+source+' ↗',sources[chosen]));
  if (chosen==='bins') panel.append(' · ',link('Service alerts ↗','https://atyourservice.seattle.gov/'));
  if (chosen==='potholes') panel.append(' · ',link('Report a pothole ↗','https://www.seattle.gov/customer-service-bureau/find-it-fix-it-mobile-app'));
}
function openService(id,focus=true) {
  const last=chosen;
  chosen=id;
  $('.back').hidden=$('.detail-layout').hidden=!id;
  grid.hidden=$('.neighborhood').hidden=!!id;
  for (const button of rail.children) button.setAttribute('aria-pressed',String(button.dataset.id===id));
  if (id) renderDetail();
  if (focus && id) $('.back').focus();
  if (focus && !id && last) values.get(last).closest('button').focus();
}
function update(id,answer,time,asOf) {
  const value=values.get(id);
  value.className='value '+(answer.tone || '');
  value.textContent=answer.value;
  value.dataset.state=answer.state;
  if (asOf) {
    value.dataset.snapshot=String(asOf);
    const clock=new Date(asOf).toLocaleTimeString('en-US',{timeZone:zone,hour:'numeric',minute:'2-digit'});
    value.append(node('small','As of '+clock+' · Updating…'));
  } else delete value.dataset.snapshot;
  answers.set(id,{...answer,time});
  if (chosen===id) renderDetail();
}
function reset() {
  site=null;
  openService(null,false);
  answers.clear();
  for (const [id,entry] of Object.entries(catalog)) update(id,{value:entry[1],state:'idle'});
  syncMark();
  showHeading();
  message();
}

async function request(url,plain=false,priority='auto') {
  try {
    const early=globalThis.scoutReports?.get(url);
    if (early) globalThis.scoutReports.delete(url);
    // Match the anonymous preload for cross-origin City Light requests.
    const credentials=url.startsWith('https:')?'same-origin':'omit';
    const response=await (early || fetch(url,{credentials,signal:AbortSignal.timeout(15000),referrerPolicy:'no-referrer',priority,
      cache:url.startsWith('https:')?'no-store':'default'}));
    if (response?.ok) return await (plain?response.text():response.json());
  } catch { /* Each service handles its own unavailable state. */ }
  return null;
}
const addressFiles=new Map();
async function addresses(number) {
  const key=addressShard(number);
  if (!addressFiles.has(key)) addressFiles.set(key,request('./addresses/'+key+'.txt?v=1',true,'high'));
  const file=await addressFiles.get(key);
  if (!file) { addressFiles.delete(key); return null; }
  return candidates(file,number);
}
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
    const match={item,version:revision};
    batch.match=match;
    match.local=request('./data/'+tile(item.point)+'.json',false,'high');
    const cancelled=()=>batch.match!==match || (pending!==batch && match.version!==revision);
    match.area=item.covered?null:(batch.area??=request('./boundaries.json'));
    match.power=Promise.all([match.area,batch.power])
      .then(([area,events])=>power(item,area,events,request,cancelled,undefined,batch.index))
      .catch(()=>unknown());
  }
  batch.match.version=revision;
  return batch.match;
}
function select(item,{save=true}={}) {
  const version=++revision;
  dismiss();
  input.blur();
  input.value=item.label.split(',')[0];
  site=item;
  message();
  if (save && !privacy.checked) setSaved(item.label,true);
  syncMark();
  showHeading();
  for (const id of values.keys()) update(id,{state:'loading',value:'Checking…'});
  const current=()=>version===revision;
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

function closeList() {
  $('.suggestions').hidden=true;
  input.setAttribute('aria-expanded','false');
  input.removeAttribute('aria-activedescendant');
  options=[];
  active=-1;
}
function dismiss() {
  closeList();
  popup.hidden=true;
  for (const button of document.querySelectorAll('nav button')) button.setAttribute('aria-expanded','false');
}
function showList(found) {
  closeList();
  options=found.slice(0,5);
  list.replaceChildren(...options.map((item,index)=>{
    const row=node('button',item.label,'place');
    row.role='option';
    row.id='place-'+index;
    row.prepend(icon('pin'));
    row.onmousedown=e=>e.preventDefault();
    row.onclick=()=>select(item);
    return row;
  }));
  $('.suggestions').hidden=!options.length;
  input.setAttribute('aria-expanded',String(!!options.length));
}

async function lookup(submit) {
  const query=input.value.trim();
  const version=++revision;
  if (site) reset();
  closeList();
  message();
  const number=houseNumber(query);
  if (!number || (submit && !query.includes(' '))) {
    if (pending) pending.match=null;
    if (submit) message('Enter a house number and street, like 400 Broad St.');
    return;
  }
  // Avoid downloading a different group for every digit of a house number.
  if (!submit && /^\d+$/.test(query)) {
    await new Promise(done=>setTimeout(done,200));
    if (version!==revision || document.activeElement!==input) return;
  }
  const file=addresses(number);
  if (query.includes(' ')) prepare();
  const rows=await file.catch(()=>null);
  if (version!==revision || (!submit && document.activeElement!==input)) return;
  if (!rows) return message('Couldn’t load the address index. Try again.');
  const found=matches(rows,query).filter(row=>row.city==='SEATTLE');
  if (found[0]?.exact && !found[1]?.exact) {
    if (submit) return select(found[0]);
    prepareMatch(prepare(),found[0]);
  } else if (pending) pending.match=null;
  if (submit) {
    input.focus();
    message(found.length?'Choose your address below.':'No match. Check the address and direction. Only Seattle addresses are indexed.');
  }
  showList(found);
}
function check() {
  if (active>=0) return select(options[active]);
  if (site && site.label.split(',')[0]===input.value) return select(site,{save:false});
  return lookup(true);
}
input.oninput=()=>lookup(false);
input.onfocus=()=>{
  dismiss();
  if (site) input.select();
  else if (input.value) lookup(false);
};
input.onkeydown=event=>{
  if (event.isComposing) return;
  if (event.key==='Enter') { event.preventDefault(); return check(); }
  if (!options.length || !['ArrowUp','ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const step=event.key==='ArrowDown'?1:-1;
  active=active<0&&step<0?options.length-1:(active+step+options.length)%options.length;
  for(const [i,row] of [...list.children].entries()) row.setAttribute('aria-selected',String(i===active));
  input.setAttribute('aria-activedescendant',list.children[active].id);
};
$('.check').onclick=check;
$('.check').disabled=false;
$('.back').onclick=()=>openService(null);
$('.wordmark').onclick=()=>{ dismiss(); openService(null,false); input.focus(); };
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape') return;
  if(!popup.hidden || !$('.suggestions').hidden) dismiss();
  else if(chosen) openService(null);
});
document.addEventListener('pointerdown',event=>{
  if(!event.target.closest('.lookup,nav,#sl-fly')) dismiss();
});
function clearSearch() {
  revision++;
  dismiss();
  popup.replaceChildren();
  reset();
  input.value='';
}
privacy.onchange=()=>{
  clearSearch();
  saved=readSaved();
  showPrivacy();
  try { sessionStorage.setItem(privateKey,privacy.checked?'1':'0'); }
  catch { message('This browser cannot remember the setting after reload.'); }
};
function setSaved(label,keep) {
  saved=readSaved();
  if (keep && saved[0]===label) return true;
  const next=saved.filter(place=>place!==label);
  if (keep) next.unshift(label);
  try {
    localStorage.setItem(savedKey,JSON.stringify(next));
    saved=next;
    return true;
  } catch {
    message('This browser blocked changes to saved places.');
    return false;
  }
}
window.addEventListener('storage',event=>{
  if (event.key!==savedKey && event.key!==null) return;
  const prefilled=!site && input.value===saved[0];
  saved=readSaved();
  if (prefilled) input.value=saved[0]||'';
  syncMark();
  if ($('.saved-button').getAttribute('aria-expanded')==='true') dismiss();
});
mark.onclick=()=>{
  if (!site) return;
  const keep=!saved.includes(site.label);
  if (!setSaved(site.label,keep)) return;
  syncMark();
  message(keep?'Saved only in this browser profile.':'Removed from this browser profile.');
};
function flyout(button,title) {
  const hide=button.getAttribute('aria-expanded')==='true';
  dismiss();
  if (hide) return false;
  popup.hidden=false;
  button.setAttribute('aria-expanded','true');
  const head=node('div',null,'flyhead');
  const close=node('button',null,'closepop');
  close.setAttribute('aria-label','Close');
  close.append(icon('x'));
  close.onclick=()=>{dismiss();button.focus();};
  head.append(node('h3',title),close);
  popup.replaceChildren(head);
  return true;
}
$('.saved-button').onclick=event=>{
  if (!flyout(event.currentTarget,'Saved places')) return;
  popup.append(node('p','Addresses you check appear here automatically. They’re saved only in this browser profile. Anyone using it can see them.'));
  const clear=node('button','Clear all saved addresses','forget');
  clear.onclick=()=>{
    if (!confirm('Clear all saved addresses from this browser profile?')) return;
    try { localStorage.removeItem(savedKey); }
    catch { message('This browser blocked changes to saved places.'); return; }
    saved=[];
    clearSearch();
    message('All saved addresses cleared.');
    input.focus();
  };
  if (saved.length) popup.append(clear);
  for (const label of saved) {
    const row=node('button',label,'place');
    row.prepend(icon('pin'));
    row.onclick=()=>{ dismiss(); input.value=label; lookup(true); };
    const entry=node('div',null,'saved-place');
    const forget=node('button','Forget','forget');
    forget.setAttribute('aria-label','Forget '+label);
    forget.onclick=()=>{
      if (!setSaved(label,false)) return;
      if (!site && input.value===label) input.value=saved[0]||'';
      syncMark();
      const neighbor=entry.nextElementSibling || entry.previousElementSibling;
      entry.remove();
      if (!saved.length) clear.remove();
      (neighbor?.querySelector('.place') || popup.querySelector('.closepop')).focus();
    };
    entry.append(row,forget);
    popup.append(entry);
  }
};
$('.how').onclick=event=>{
  if (!flyout(event.currentTarget,'How it works')) return;
  popup.append(node('p','Check one Seattle address for all nine services. Open a result for details and the city source. Press Check again to refresh live reports.'),
    node('p','Street matching runs locally using Seattle and King County data. The host sees shared address files and area tiles. An exact match can load a shared area tile before selection. Heavy snow activity can trigger a request to SDOT for an approximate area. No analytics.'),
    node('p','Seattle Scout doesn’t share your saved places with other visitors. Anyone using this browser profile can see them. Private mode hides them and pauses saving in this tab. Network requests still go through. You can clear the list under Saved places.'),
    node('p','Independent estimates only. City reports can lag. Public data from Seattle, Seattle City Light and King County GIS. Do not resell King County data.'),
    link('King County data terms ↗','https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights'));
};
showPrivacy();
reset();
if (saved[0]) input.value=saved[0];
prepare();
