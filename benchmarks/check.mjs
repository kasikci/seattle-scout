import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sources } from '../docs/sources.mjs';

export function passes(row,catalog=sources) {
  const keys=Object.keys(catalog);
  return row.mode==='cold' && row.feedCache?.length===0 &&
    keys.every(id=>row.statuses[id]==='ready' && Number.isFinite(row.services[id]) && row.services[id]>0) &&
    row.all===Math.max(...keys.map(id=>row.services[id])) && row.all<1000;
}

export function series(rows,catalog=sources) {
  const cold=rows.filter(row=>row.mode==='cold');
  return cold.length===30 && cold.every((row,i)=>row.trial===i+1 && passes(row,catalog));
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const rows=readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse);
  const cold=rows.filter(row=>row.mode==='cold');
  const catalog=process.argv.includes('--eastside')?(await import('../docs/eastside.mjs')).catalog:sources;
  console.log(cold.filter(row=>passes(row,catalog)).length+' of '+cold.length+' cold visits verified all nine services under 1000 ms');
  if(!series(rows,catalog)) process.exitCode=1;
}
