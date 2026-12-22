// Emit one self-contained UI request. The source modules use only named
// imports, share no bindings and are ordered below with dependencies first.
import { readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { feed } from '../docs/outages.mjs';
import { snowFeed } from '../docs/live.mjs';
import { waterFeed } from '../docs/sources.mjs';
const read=name=>readFileSync('docs/'+name,'utf8');
const modules=['lookup','geo','services','outages','sources','live','app'];
const js=modules.map((name,i)=>read(name+'.mjs').replace(
  /^import \{ ([\w, ]+) \} from '\.\/(\w+)\.mjs(?:\?v=\d+)?';\n/gm,
  (_,names,from)=>{
    if (!modules.slice(0,i).includes(from) || names.includes(' as ')) throw Error('Unsupported import in '+name);
    return '';
  })).join('\n');
if (/^import\b/m.test(js) || /<\/script/i.test(js)) throw Error('Unsupported inline script');
execFileSync(process.execPath,['--check','--input-type=module'],{input:js});
const preload=[feed,waterFeed,...snowFeed(url=>url)].map(url=>
  '<link rel="preload" as="fetch" href="'+url.replaceAll('&','&amp;')+'" crossorigin fetchpriority="high">').join('\n  ');
const html=read('index.html')
  .replace(/^  <link rel="(?:modulepreload|preconnect)".*\n/gm,'')
  .replace(/<link rel="stylesheet".*?>/,()=>preload+'\n  <style>\n'+read('style.css')+'</style>')
  .replace(/<script type="module" src=".*?"><\/script>/,()=>'<script type="module">\n'+js+'</script>');
if (!html.includes(js) || !html.includes('<style>')) throw Error('Missing styles or script');
mkdirSync('dist',{recursive:true});
for (const name of ['addresses','data','boundaries.json','outage-index.json']) {
  cpSync('docs/'+name,'dist/'+name,{recursive:true});
}
writeFileSync('dist/index.html',html);
