import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { matches } from '../docs/lookup.mjs';
import { addressFile, readAddresses, eastAnswers } from '../docs/eastside.mjs';
import { eastCities, parcelRow } from '../scripts/eastside.mjs';

const library={ADDR_FULL:'1111 110TH AVE NE',CTYNAME:'BELLEVUE',POSTALCTYNAME:'Bellevue',
  ZIP5:'98004',LAT:47.621,LON:-122.194};

test('Eastside parcels retain only matched street information and coordinates',()=>{
  const row=parcelRow({...library,KCTP_ATTN:'private',PIN:'property',UNIT_NUM:'unit'});
  assert.deepEqual(row,['1111 110TH AVE NE','Bellevue','','98004',621000,194000]);
  assert.ok(eastCities.includes('Mercer Island'));
});

test('out-of-region parcels and missing street locations are excluded',()=>{
  for (const change of [{CTYNAME:'Seattle'},{ADDR_FULL:''},{LAT:null},{LON:-121},{ADDR_FULL:'0 NE 8TH ST'}]) {
    assert.equal(parcelRow({...library,...change}),null);
  }
});

test('nearest facilities use the mapped point and retain a distance in meters',async()=>{
  const {nearest}=await import('../scripts/eastside.mjs');
  const find=nearest([
    {attributes:{name:'North'},geometry:{x:-122.18,y:47.621}},
    {attributes:{name:'West'},geometry:{x:-122.181,y:47.62}},
  ],a=>[a.name]);
  assert.deepEqual(find(-122.18,47.62),[75,'West']);
  assert.throws(()=>nearest([{geometry:null}],()=>[]));
});

function findCityHall(street,city) {
  const number=parseInt(street,10);
  const text=readFileSync('docs'+addressFile(number)+'.txt','utf8');
  const results=matches(readAddresses(text,number),street+', '+city).filter(item=>item.exact);
  assert.equal(results.length,1,city);
  return results[0];
}

test('six civic addresses resolve nine local services, including school and utility boundaries',()=>{
  for (const [street,city,hauler,school] of [
    ['450 110th Ave NE','Bellevue','Republic Services','Bellevue'],
    ['15670 NE 85th St','Redmond','Recology','Lake Washington'],
    ['123 5th Ave','Kirkland','Waste Management','Lake Washington'],
    ['130 E Sunset Way','Issaquah','Recology','Issaquah'],
    ['801 228th Ave SE','Sammamish','Republic Services','Issaquah'],
    ['9611 SE 36th St','Mercer Island','Recology','Mercer Island'],
  ]) {
    const item=findCityHall(street,city);
    assert.equal(item.area,city);
    const answers=eastAnswers(item,item.built);
    assert.equal(Object.keys(answers).length,9);
    for(const answer of Object.values(answers)) assert.equal(answer.state,'ready',city+' '+answer.note);
    assert.equal(answers.bins.value,hauler);
    assert.equal(answers.school.value,school);
    assert.equal(answers.power.value,'Puget Sound Energy');
    assert.match(answers.power.url,/pse\.com\/en\/outage\/outage-map/);
    assert.match(answers.power.note,/outage/i);
    assert.match(answers.school.url,/^https:/);
    assert.match(answers.water.url,/^https:/);
    assert.match(answers.sewer.url,/^https:/);
  }
});

test('outdated, conflicting or missing data never turns into a provider or outage claim',()=>{
  const item=findCityHall('450 110th Ave NE','Bellevue');
  for(const changes of [{built:0},{facts:null},{facts:'bad'},{built:item.built-8*86400000}]) {
    const answers=eastAnswers({...item,...changes},item.built);
    assert.ok(Object.values(answers).every(a=>a.state==='unknown'));
  }
  const facts=JSON.parse(item.facts);
  facts[1]='CITY OF SEATTLE - (WA)';
  facts[2]='?';
  facts[3]='-';
  const results=eastAnswers({...item,facts:JSON.stringify(facts)},item.built);
  for (const id of ['power','water','sewer']) assert.equal(results[id].state,'unknown');
  assert.equal(results.bins.state,'ready');
  assert.throws(()=>readAddresses('bad data',450));
});

test('two cities sharing a street require a choice and postal aliases still work',()=>{
  const text='1234567890000\n'+['Medina\tBellevue\t98039','Kirkland\t\t98033']
    .map(city=>'100 MAIN ST\t'+city+'\t640000\t200000\t[]').join('\n');
  const rows=readAddresses(text,100);
  assert.equal(matches(rows,'100 Main Street').filter(r=>r.exact).length,2);
  assert.equal(matches(rows,'100 Main St, Bellevue WA 98039')[0].area,'Medina');
  assert.equal(matches(rows,'100 Main St 98033')[0].area,'Kirkland');
});

test('one search page includes both service sets and preserves old bookmarks',async()=>{
  const {createHash}=await import('node:crypto');
  const html=readFileSync('dist/index.html','utf8');
  assert.doesNotMatch(html,/href="\/eastside\/"/);
  assert.match(html,/id="sl-school"/);
  assert.match(html,/id="sl-snow"/);
  for(const [,tag,body] of html.matchAll(/<(script|style)[^>]*>([\s\S]*?)<\/\1>/g)){
    const hash=createHash('sha256').update(body).digest('base64');
    assert.ok(html.includes("'sha256-"+hash+"'"));
  }
  assert.match(readFileSync('dist/eastside/index.html','utf8'),/http-equiv="refresh" content="0;url=\/"/);
  assert.deepEqual(readFileSync('docs'+addressFile(450)+'.txt'),readFileSync('dist'+addressFile(450)+'.txt'));
});

test('all covered cities have records in the right small release files',()=>{
  const cities=new Set();
  const files=readdirSync('dist/data/eastside');
  assert.equal(files.length,1021);
  for(const file of files) {
    const path='/data/eastside/'+file;
    const text=readFileSync('dist'+path,'utf8');
    assert.ok(gzipSync(text).length<16*1024,file);
    for(const line of text.trim().split('\n').slice(1)) {
      const [street,city]=line.split('\t',2);
      cities.add(city);
      assert.equal(path,addressFile(parseInt(street,10))+'.txt');
    }
  }
  assert.deepEqual(cities,new Set(eastCities));
});


test('coverage lists all indexed communities in the common address box',()=>{
  const html=readFileSync('dist/index.html','utf8');
  const note=html.match(/<details class="coverage">([\s\S]*?)<\/details>/)?.[1];
  assert.ok(note.includes(eastCities.length+' Eastside communities'));
  assert.match(note,/Seattle/);
  assert.match(note,/Bothell \(King County only\)/);
  assert.match(note,/Beaux Arts Village/);
  for(const city of eastCities) assert.ok(note.includes(city),city);
});

test('one small download contains every Seattle and Eastside record for a house number',async()=>{
  const {placeShard}=await import('../docs/lookup.mjs');
  const files=new Map();
  let stamp;
  for(const dir of ['docs/addresses','docs/data/eastside']){
    for(const name of readdirSync(dir)){
      const rows=readFileSync(dir+'/'+name,'utf8').trimEnd().split('\n');
      if(dir==='docs/data/eastside'){
        const built=rows.shift();
        stamp??=built;
        assert.equal(stamp,built);
      }
      for(const row of rows){
        if(dir==='docs/addresses'&&row.split('\t',2)[1]!=='Seattle')continue;
        const id=placeShard(parseInt(row,10));
        if(!files.has(id))files.set(id,[]);
        files.get(id).push(row);
      }
    }
  }
  assert.equal(files.size,2357);
  for(const [id,rows] of files){
    const text=readFileSync('dist/places/'+id+'.txt','utf8');
    assert.equal(text,stamp+'\n'+rows.sort().join('\n')+'\n');
    assert.ok(gzipSync(text).length<10*1024,id+' compressed size');
  }
  for(const [number,city,street] of [[450,'BELLEVUE','450 110th Ave NE'],[400,'SEATTLE','400 Broad St']]){
    const text=readFileSync('dist/places/'+placeShard(number)+'.txt','utf8');
    const [item]=matches(readAddresses(text,number),street);
    assert.equal(item.city,city);
    assert.equal(item.exact,true);
  }
});
