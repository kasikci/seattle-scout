// Emit one self-contained UI request. The source modules use only named
// imports, share no bindings and are ordered below with dependencies first.
import { readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { feed } from '../docs/outages.mjs';
import { snowFeed } from '../docs/live.mjs';
import { waterFeed } from '../docs/sources.mjs';
import { eastCities } from './eastside.mjs';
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
const css='\n'+read('style.css');
function coverageNote(east) {
  const names={'Beaux Arts':'Beaux Arts Village',Bothell:'Bothell (King County only)'};
  const cities=eastCities.map(city=>names[city]||city).sort();
  const summary=(east?'See all ':'Seattle and ')+cities.length+' Eastside communities';
  const guide=east?'For Seattle addresses, use <a href="/">Seattle Scout</a>.':
    'Search Seattle here. For the communities below, use <a href="/eastside/">Eastside Scout</a>.';
  return '<details class="coverage"><summary>'+summary+'</summary><p>'+guide+'</p><p>'+
    new Intl.ListFormat('en-US').format(cities)+'.</p></details>';
}

function page(region) {
  const east=region==='eastside';
  const modules=['lookup','geo','services',...(east?[]:['outages','sources','live']),region,'app'];
  const js=modules.map((name,i)=>read(name+'.mjs').replace(
    /^import \{ ([\w, ]+) \} from '\.\/(\w+)\.mjs(?:\?v=\d+)?';\n/gm,
    (_,names,from)=>{
      if (from==='seattle' && name==='app') from=region;
      if (!modules.slice(0,i).includes(from) || names.includes(' as ')) throw Error('Unsupported import in '+name);
      return '';
    })).join('\n').replace(/^ *\/\/.*\n/gm,'').replace(/^ +/gm,'');
  if (/^import\b/m.test(js) || /<\/script/i.test(js)) throw Error('Unsupported inline script');
  execFileSync(process.execPath,['--check','--input-type=module'],{input:js});
  let template=read('index.html');
  if (east) {
    template=template.replaceAll('Seattle Scout','Eastside Scout')
      .replace('Seattle street address','Eastside street address')
      .replace('Enter a street address','Street address and city')
      .replace('Unofficial Seattle guide','Unofficial Eastside guide')
      .replace('href="/eastside/">Eastside','href="/">Seattle')
      .replace(/<meta name="description".*>/,'<meta name="description" content="Find utilities, schools, garbage collection, transit and more for an Eastside street address in King County.">')
      .replace(/<g id="sl-needle"[\s\S]*?<\/g>/,read('eastside-towers.svg'))
      .replace(/<g id="sl-ferry"[\s\S]*?<\/g>/,read('eastside-boat.svg'))
      .replace(/<symbol id="sl-snow"[\s\S]*?(?=<symbol id="sl-council")/,read('eastside-icons.svg'));
  }
  const policy=[
    "default-src 'none'", "base-uri 'none'", "form-action 'none'", "img-src 'self' data:",
    east?"connect-src 'self'":"connect-src 'self' https://utilisocial.io https://utility.arcgis.com https://services.arcgis.com",
    "script-src "+(east?'':hash(early)+' ')+hash('\n'+js), "style-src "+hash(css),
  ].join('; ');
  const html=template
    .replace('<!-- coverage -->',coverageNote(east))
    .replace('<meta charset="utf-8">',m=>m+'\n  <meta http-equiv="Content-Security-Policy" content="'+policy+'">')
    .replace(/^  <link rel="(?:modulepreload|preconnect)".*\n/gm,'')
    .replace(/<link rel="stylesheet".*?>/,()=>(east?'':preload)+'\n  <style>'+css+'</style>')
    .replace(/<script type="module" src=".*?"><\/script>/,()=>'<script type="module">\n'+js+'</script>');
  if (!html.includes(js) || !html.includes('<style>')) throw Error('Missing styles or script');
  return html;
}

mkdirSync('dist',{recursive:true});
for (const name of ['addresses','data','boundaries.json','outage-index.json']) {
  cpSync('docs/'+name,'dist/'+name,{recursive:true});
}
// Preserve the full index for builds and older clients. A lookup normally
// needs no rings, or at most one small group of exact, versioned shapes.
const groups=Array.from({length:32},()=>({}));
for(const [key,rings] of Object.entries(JSON.parse(read('outage-index.json')))) {
  groups[Number(key.split(':')[0])%32][key]=rings;
}
mkdirSync('dist/power',{recursive:true});
groups.forEach((group,i)=>writeFileSync('dist/power/'+i+'.json',JSON.stringify(group)));
writeFileSync('dist/index.html',page('seattle'));
mkdirSync('dist/eastside',{recursive:true});
writeFileSync('dist/eastside/index.html',page('eastside'));
