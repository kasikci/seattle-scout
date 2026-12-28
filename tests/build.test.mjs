import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import { addressShard, matches, candidates } from '../docs/lookup.mjs';
import { coverage, feed } from '../docs/outages.mjs';
import { snowFeed } from '../docs/live.mjs';
import { waterFeed } from '../docs/sources.mjs';

const read = file => readFileSync('docs/' + file, 'utf8');
const addresses = number => candidates(read('addresses/' + addressShard(number) + '.txt'), number);

test('number prefixes share downloads and the last request determines the earlier file groups', () => {
  assert.equal(addressShard(1), addressShard(18));
  assert.equal(addressShard(18), addressShard(99));
  assert.equal(addressShard(1850), addressShard(18509));
  const parents = new Map();
  for (let number = 1000; number <= 9999; number++) {
    const key = addressShard(number);
    const parent = addressShard(Math.floor(number / 10));
    if (parents.has(key)) assert.equal(parents.get(key), parent);
    parents.set(key, parent);
  }
});

test('the browser finds built addresses throughout a house number as it is typed', () => {
  for (const number of [1, 18, 185, 1850, 18500]) {
    assert.ok(addresses(number).length, String(number));
  }
});

test('the built index resolves the Space Needle and flags downtown network coverage', () => {
  const area = JSON.parse(read('boundaries.json'));
  for (const [number, street, status] of [[400, 'Broad St', 'covered'], [600, '4th Ave', 'network']]) {
    const rows = addresses(number);
    const [match] = matches(rows, number + ' ' + street + ', Seattle');
    assert.ok(match.exact);
    assert.equal(coverage(match.point, area), status);
    assert.equal(match.covered,status==='covered');
  }
});

test('the Allen School address autocompletes at the county point for the same building', () => {
  const campus = addresses(185);
  const county = addresses(3785);
  const [building] = matches(county, '3785 East Stevens Way NE');
  assert.ok(building.exact);
  const address = '185 E Stevens Way NE';
  for (let length = 5; length <= address.length; length++) {
    const prefix = address.slice(0, length);
    const suggestion = matches(campus, prefix).find(item => item.label === address + ', Seattle, WA 98195');
    assert.ok(suggestion, prefix);
    assert.equal(suggestion.exact, length === address.length);
    assert.deepEqual(suggestion.point, building.point);
  }
  assert.ok(matches(campus, '185 East Stevens Way NE, Seattle, WA 98195-2350')[0].exact);
  assert.deepEqual(matches(campus, '185 W Stevens Way NE'), []);
});

test('each address download is under 32 KiB gzipped', () => {
  const files = readdirSync('docs/addresses');
  assert.equal(files.length, 259);
  for (const file of files) {
    const size = gzipSync(read('addresses/' + file)).length;
    assert.ok(size > 0 && size < 32768, file + ' compressed to ' + size + ' bytes');
  }
});

test('city address points fill county gaps without duplicating existing Seattle addresses', () => {
  for (const [number, street] of [[3787, 'E Stevens Way NE'], [3990, 'W Stevens Way NE'], [400, 'Broad St']]) {
    const rows = addresses(number);
    const exact = matches(rows, number + ' ' + street + ', Seattle').filter(row => row.exact);
    assert.equal(exact.length, 1, number + ' ' + street);
    assert.ok(exact[0].point.every(Number.isFinite));
  }
});

test('the public page loads matching versions of the app, autocomplete module and address data', () => {
  const html = read('index.html');
  const app = read('app.mjs');
  const version = html.match(/src="\.\/app\.mjs\?v=(\d+)"/)?.[1];
  assert.ok(version);
  assert.ok(html.includes('href="./lookup.mjs?v=' + version + '"'));
  assert.ok(app.includes("from './lookup.mjs?v=" + version + "'"));
  assert.ok(app.includes("'.txt?v=" + version + "'"));
});

test('the review release uses the current brand and headline', () => {
  const page = readFileSync('dist/index.html','utf8');
  assert.match(page, /<title>Seattle Scout · Services near you<\/title>/);
  assert.match(page, /aria-label="Seattle Scout home"/);
  assert.match(page, /<h1>Services near you<\/h1>/);
});

// Both nine-service catalogs and icon sets now ship in this one request.
// Bound the complete download too, below the prior Seattle median of 42 KiB.
test('the unified UI stays under 30 KiB and UI plus lookup under 40 KiB gzipped', () => {
  const page = readFileSync('dist/index.html','utf8');
  assert.match(page, /<style>/);
  assert.match(page, /<script type="module">/);
  assert.doesNotMatch(page, /<script[^>]+src=|^(?:import|export)\s|rel="(?:stylesheet|modulepreload)"/m);
  const size=gzipSync(page).length;
  assert.ok(size < 30*1024);
  for(const name of readdirSync('dist/places')){
    assert.ok(size+gzipSync(readFileSync('dist/places/'+name)).length < 40*1024,name);
  }
});

test('the release starts the power feed before inline styles and scripts', () => {
  const page = readFileSync('dist/index.html','utf8');
  const head = page.slice(0,page.indexOf('<style>'));
  assert.ok(head.includes('<link rel="preload" as="fetch" href="'+feed+'" crossorigin'));
});

test('the release preloads the same water and snow URLs that the app checks', () => {
  const head = readFileSync('dist/index.html','utf8').split('<style>')[0];
  // ArcGIS advertises 30s of browser caching. A plain link preload
  // would serve the previous check on a quick reload.
  assert.ok(head.includes(JSON.stringify([waterFeed,...snowFeed(url=>url)])));
  assert.match(head,/fetch\(url,\{cache:"no-store"/);
});

test('shared reference data starts before script initialization',()=>{
  const head=readFileSync('dist/index.html','utf8').split('<style>')[0];
  for(const path of ['./data/city.json','./data/reports.json?v=']) {
    assert.ok(head.includes(path),path);
  }
  assert.ok(!head.includes('./addresses/'));
  assert.ok(!head.includes('./boundaries.json'),'service map is only a fallback for unchecked points');
  assert.ok(!head.includes('./outage-index.json'),'full polygons load only if needed');
});

test('the Ballard Branch library benchmark matches built service flags and neighboring records', async () => {
  const { tile } = await import('../docs/geo.mjs');
  const [site] = matches(addresses(5614), '5614 22nd Ave NW');
  assert.equal(site.label,'5614 22nd Ave NW, Seattle, WA 98107');
  assert.match(site.facts,/^222A61\d+$/);
  const city = JSON.parse(read('data/city.json'));
  assert.ok(city.neighborhoods[site.facts.slice(6)]);
  assert.ok(city.members[site.facts[4]][0]);
  const area = JSON.parse(read('data/'+tile(site.point)+'.json'));
  assert.equal(area.built,city.times.built);
  assert.ok(area.parking.length && city.restrooms.length);
  for (const name of ['addresses/'+addressShard(5614)+'.txt', 'data/city.json', 'data/'+tile(site.point)+'.json', 'boundaries.json', 'outage-index.json', 'data/reports.json']) {
    assert.equal(readFileSync('dist/'+name,'utf8'),read(name));
  }
});

test('release policy covers the exact scripts and stylesheet and restricts data requests',async()=>{
  const {createHash}=await import('node:crypto');
  const html=readFileSync('dist/index.html','utf8');
  const policy=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(policy && policy.index<html.indexOf('<link'));
  const rules=policy[1].split('; ').map(s=>s.split(' '));
  const sources=name=>rules.find(r=>r[0]===name)?.slice(1);
  for(const name of ['default-src','form-action','base-uri']) assert.deepEqual(sources(name),["'none'"]);
  assert.deepEqual(sources('connect-src'),["'self'",'https://utilisocial.io','https://utility.arcgis.com','https://services.arcgis.com',
    'https://seattlescout.goatcounter.com/count']);
  for(const tag of ['script','style']) {
    const matches=[...html.matchAll(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','g'))];
    assert.equal(matches.length,tag==='script'?2:1);
    assert.deepEqual(sources(tag+'-src'),matches.map(m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'"));
  }
  assert.doesNotMatch(html,/\sstyle="|unsafe-inline|unsafe-eval/);
});

test('the release includes only Scout’s fixed counter and explains it in the help panel',()=>{
  const html=readFileSync('dist/index.html','utf8');
  assert.match(html,/countVisit\(window,privacy\)/);
  assert.match(html,/https:\/\/seattlescout\.goatcounter\.com\/count\?p=\//);
  assert.doesNotMatch(html,/seattlepower\.goatcounter|No analytics|goatcounter\.com\/count\.js/i);
  assert.match(html,/GoatCounter.{1,55}without cookies/);
});

test('smaller outage files preserve every original full-precision ring and version',()=>{
  const expected=JSON.parse(read('outage-index.json'));
  let count=0;
  for(let part=0;part<32;part++) {
    const file=JSON.parse(readFileSync('dist/power/'+part+'.json','utf8'));
    for (const [key,rings] of Object.entries(file)) {
      assert.equal(Number(key.split(':')[0])%32,part);
      assert.deepEqual(rings,expected[key]);
      count++;
    }
  }
  assert.equal(count,Object.keys(expected).length);
});
