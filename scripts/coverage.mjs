// Count distinct address labels using the same deduplication, confidence and
// freshness checks as the browser. Output contains totals only, never addresses.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { catalog, eastAnswers, readAddresses } from '../docs/eastside.mjs';

const services=Object.keys(catalog);

export function coverage(dir='dist/places',now=Date.now()) {
  const report=new Map();
  for(const name of readdirSync(dir)) {
    const [stamp,...rows]=readFileSync(dir+'/'+name,'utf8').trimEnd().split('\n');
    const groups=new Map();
    for(const row of rows) {
      // Seattle has a separate live service catalog.
      if(row.split('\t',2)[1]==='Seattle') continue;
      const number=parseInt(row,10);
      if(!groups.has(number)) groups.set(number,[]);
      groups.get(number).push(row);
    }
    for(const [number,lines] of groups) {
      for(const item of readAddresses(stamp+'\n'+lines.join('\n'),number)) {
        if(!report.has(item.area)) report.set(item.area,{
          total:0,conflicts:0,complete:0,ready:Object.fromEntries(services.map(id=>[id,0])),
        });
        const stats=report.get(item.area);
        stats.total++;
        if(!item.facts) stats.conflicts++;
        const answers=eastAnswers(item,now);
        let complete=true;
        for(const id of services) {
          if(answers[id].state==='ready') stats.ready[id]++;
          else complete=false;
        }
        if(complete) stats.complete++;
      }
    }
  }
  return report;
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
  console.log(['area','addresses','conflicting_records','all_nine',...services].join(','));
  for(const [area,{total,conflicts,complete,ready}] of [...coverage()].sort(([a],[b])=>a.localeCompare(b))) {
    console.log([area,total,conflicts,complete,...services.map(id=>ready[id])].join(','));
  }
}
