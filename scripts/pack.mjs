// Emit one self-contained UI request. Dependencies come first. The Eastside
// module has its own scope because the service catalogs share binding names.
import { readdirSync, readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { feed } from '../docs/outages.mjs';
import { snowFeed } from '../docs/live.mjs';
import { waterFeed } from '../docs/sources.mjs';
import { placeShard } from '../docs/lookup.mjs';
import { countyPostalCities, eastCities } from './eastside.mjs';
const read=name=>readFileSync('docs/'+name,'utf8');
// ArcGIS permits 30s of caching. Fetch once per navigation, bypassing
// the browser cache even when a user reloads within that window.
const feeds=JSON.stringify([waterFeed,...snowFeed(url=>url)]);
const early=`globalThis.scoutReports=new Map(${feeds}.map(url=>[
    url,fetch(url,{cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(15000)}).catch(()=>null)
  ]))
  for (const url of ['./data/reports.json?v='+Math.floor(Date.now()/60000),'./data/city.json']) {
    globalThis.scoutReports.set(url,fetch(url,{credentials:"omit",signal:AbortSignal.timeout(15000)}).catch(()=>null))
  }`;
const preload=`<link rel="preload" as="fetch" href="${feed}" crossorigin fetchpriority="high">
  <script>${early}</script>`;
const hash=body=>"'sha256-"+createHash('sha256').update(body).digest('base64')+"'";
const css=read('style.css').replace(/\s*([{};])\s*/g,'$1');
function coverageNote() {
  const names={'Beaux Arts':'Beaux Arts Village',Bothell:'Bothell (King County only)'};
  const cities=eastCities.map(city=>names[city]||city).sort();
  return '<details class="coverage"><summary>Seattle and '+cities.length+' Eastside communities</summary>'+
    '<p>Enter a street and city above. The nine services change with your address.</p><p>'+
    new Intl.ListFormat('en-US').format(cities)+'.</p>'+
    '<p>We also cover mapped addresses in unincorporated King County with '+
    new Intl.ListFormat('en-US').format(countyPostalCities)+' mailing addresses. Enter the mailing city or ZIP. '+
    'Water and sewer maps have gaps, especially outside city limits.</p></details>';
}

function page() {
  const modules=['lookup','geo','services','outages','sources','live','seattle','eastside','visits','app'];
  const js=modules.map((name,i)=>{
    const source=read(name+'.mjs').replace(/^import \* as east from '\.\/eastside\.mjs';\n/m,'').replace(
      /^import \{ ([\w, ]+) \} from '\.\/(\w+)\.mjs(?:\?v=\d+)?';\n/gm,
      (_,names,from)=>{
        if (!modules.slice(0,i).includes(from) || names.includes(' as ')) throw Error('Unsupported import in '+name);
        return '';
      });
    if (name!=='eastside') return source;
    // Keep the two service catalogs in distinct scopes in the single page.
    const names=[...source.matchAll(/^export (?:function|const) (\w+)/gm)].map(m=>m[1]);
    return 'const east=(()=>{\n'+source.replace(/^export /gm,'')+'\nreturn {'+names.join(',')+'};})();';
  }).join('\n').replace(/^ *\/\/.*\n/gm,'').replace(/^ +/gm,'')
    .replace(/^export /gm,'').replace(/; +\/\/.*$/gm,';').replace(/\n{2,}/g,'\n');
  if (/^import\b/m.test(js) || /<\/script/i.test(js)) throw Error('Unsupported inline script');
  execFileSync(process.execPath,['--check','--input-type=module'],{input:js});
  const template=read('index.html');
  const policy=[
    "default-src 'none'", "base-uri 'none'", "form-action 'none'", "img-src 'self' data:",
    "connect-src 'self' https://utilisocial.io https://utility.arcgis.com https://services.arcgis.com https://seattlescout.goatcounter.com/count",
    "script-src "+hash(early)+' '+hash('\n'+js), "style-src "+hash(css),
  ].join('; ');
  const html=template
    .replace('<!-- coverage -->',coverageNote())
    .replace('<meta charset="utf-8">',m=>m+'\n  <meta http-equiv="Content-Security-Policy" content="'+policy+'">')
    .replace(/^  <link rel="(?:modulepreload|preconnect)".*\n/gm,'')
    .replace(/^ +/gm,'')
    .replace(/<link rel="stylesheet".*?>/,()=>preload+'\n  <style>'+css+'</style>')
    .replace(/<script type="module" src=".*?"><\/script>/,()=>'<script type="module">\n'+js+'</script>');
  if (!html.includes(js) || !html.includes('<style>')) throw Error('Missing styles or script');
  return html;
}

mkdirSync('dist',{recursive:true});
for (const name of ['addresses','data','boundaries.json','outage-index.json']) {
  cpSync('docs/'+name,'dist/'+name,{recursive:true});
}
// Combine both regions by house number. A single request can disambiguate
// identical streets across cities and carries its own Eastside snapshot time.
const places=new Map();
function addPlace(row) {
  const id=placeShard(parseInt(row,10));
  if(!places.has(id)) places.set(id,[]);
  places.get(id).push(row);
}
let built;
for(const file of readdirSync('docs/data/eastside')){
  const [stamp,...rows]=read('data/eastside/'+file).trimEnd().split('\n');
  built??=stamp;
  if (built!==stamp) throw Error('Mixed Eastside snapshots');
  for(const row of rows) addPlace(row);
}
for(const file of readdirSync('docs/addresses')){
  for(const row of read('addresses/'+file).trimEnd().split('\n')){
    if(row.split('\t',2)[1]==='Seattle') addPlace(row);
  }
}
mkdirSync('dist/places',{recursive:true});
for(const [id,rows] of places){
  writeFileSync('dist/places/'+id+'.txt',built+'\n'+rows.sort().join('\n')+'\n');
}

// Preserve the full index for builds and older clients. A lookup normally
// needs no rings, or at most one small group of exact, versioned shapes.
const groups=Array.from({length:32},()=>({}));
for(const [key,rings] of Object.entries(JSON.parse(read('outage-index.json')))) {
  groups[Number(key.split(':')[0])%32][key]=rings;
}
mkdirSync('dist/power',{recursive:true});
groups.forEach((group,i)=>writeFileSync('dist/power/'+i+'.json',JSON.stringify(group)));
writeFileSync('dist/index.html',page());
mkdirSync('dist/eastside',{recursive:true});
writeFileSync('dist/eastside/index.html','<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><title>Seattle Scout</title><a href="/">Search Seattle and the Eastside</a>');
